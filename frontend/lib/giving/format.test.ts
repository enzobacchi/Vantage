import { describe, expect, it } from "vitest"

import {
  aboutMoney,
  compactMoney,
  fullDate,
  gapLabel,
  giftDate,
  giftMoney,
  giftsCount,
  localDay,
  numberWord,
  panelHeading,
  showingLine,
  thankedCell,
  thankedLine,
  visibleNote,
  wholeMoney,
} from "./format"

describe("giftMoney", () => {
  it("shows cents only when present", () => {
    expect(giftMoney(1000)).toBe("$1,000")
    expect(giftMoney(250.5)).toBe("$250.50")
    expect(giftMoney(0)).toBe("$0")
  })
  it("uses a dash for no amount and a true minus for refunds", () => {
    expect(giftMoney(null)).toBe("—")
    expect(giftMoney(-50)).toBe("−$50")
    expect(giftMoney(-1234.5)).toBe("−$1,234.50")
  })
})

describe("wholeMoney", () => {
  it("rounds to whole dollars", () => {
    expect(wholeMoney(412860)).toBe("$412,860")
    expect(wholeMoney(12.6)).toBe("$13")
    expect(wholeMoney(-9000)).toBe("−$9,000")
  })
})

describe("giftDate", () => {
  it("drops the year in the current calendar year", () => {
    expect(giftDate("2026-12-01", "2026-12-03")).toBe("Dec 1")
    expect(giftDate("2025-12-01", "2026-12-03")).toBe("Dec 1, 2025")
    expect(giftDate(null, "2026-12-03")).toBe("—")
  })
})

describe("fullDate", () => {
  it("writes the whole date", () => {
    expect(fullDate("2026-11-28")).toBe("November 28, 2026")
  })
})

describe("localDay", () => {
  it("gives the calendar day in a time zone", () => {
    expect(localDay("2026-12-03T02:30:00Z", "America/New_York")).toBe("2026-12-02")
    expect(localDay("2026-12-03T02:30:00Z", "UTC")).toBe("2026-12-03")
    expect(localDay("2026-12-03T23:30:00Z", "Pacific/Auckland")).toBe("2026-12-04")
  })
})

describe("thankedCell / thankedLine", () => {
  it("handles a thanked gift in the viewer's time zone", () => {
    expect(thankedCell("2026-12-02T15:00:00Z", "2026-12-03", "UTC")).toBe("Thanked Dec 2")
    expect(thankedCell("2025-12-02T15:00:00Z", "2026-12-03", "UTC")).toBe("Thanked Dec 2, 2025")
    expect(thankedCell("2026-12-03T02:00:00Z", "2026-12-03", "America/New_York")).toBe("Thanked Dec 2")
    expect(thankedCell(null, "2026-12-03", "UTC")).toBe("Not yet")
  })
  it("writes the line for the panel", () => {
    expect(thankedLine("2026-12-02T15:00:00Z", "Dana", "UTC")).toBe("Thanked on December 2, 2026 by Dana")
    expect(thankedLine("2026-12-02T15:00:00Z", null, "UTC")).toBe("Thanked on December 2, 2026")
    expect(thankedLine("2026-12-02T15:00:00Z", "  ", "UTC")).toBe("Thanked on December 2, 2026")
    expect(thankedLine(null, "Dana", "UTC")).toBe("Not thanked yet")
  })
})

describe("visibleNote", () => {
  it("joins memo and notes with a blank line", () => {
    expect(visibleNote(" Spring appeal ", " Call back ")).toBe("Spring appeal\n\nCall back")
  })
  it("drops a memo that is only a QuickBooks reference", () => {
    expect(visibleNote("qb_sales_receipt_id:123", null)).toBeNull()
    expect(visibleNote("QB_INVOICE_ID: 9", "Thanks")).toBe("Thanks")
    expect(visibleNote("qb_sales_receipt_id:1", "")).toBeNull()
  })
  it("keeps a memo that merely mentions the reference", () => {
    expect(visibleNote("See qb_invoice_id:5", null)).toBe("See qb_invoice_id:5")
  })
  it("shows identical text once, and null when empty", () => {
    expect(visibleNote("Same", "Same")).toBe("Same")
    expect(visibleNote(null, null)).toBeNull()
    expect(visibleNote("  ", " ")).toBeNull()
    expect(visibleNote(null, "Only notes")).toBe("Only notes")
  })
})

describe("panelHeading", () => {
  it("names the giver or says there is no name", () => {
    expect(panelHeading({ amount: 1000, donorName: "Sam Okafor" })).toBe("$1,000 from Sam Okafor")
    expect(panelHeading({ amount: 1000, donorName: null })).toBe("$1,000, no name on record")
    expect(panelHeading({ amount: 250.5, donorName: "  " })).toBe("$250.50, no name on record")
    expect(panelHeading({ amount: null, donorName: "Sam Okafor" })).toBe("A gift from Sam Okafor")
    expect(panelHeading({ amount: null, donorName: null })).toBe("A gift, no name on record")
  })
})

describe("showingLine", () => {
  it("counts from the first row on the page (page is 0-based)", () => {
    expect(showingLine({ page: 0, pageSize: 50, total: 9273 })).toBe("Showing 1–50 of 9,273")
    expect(showingLine({ page: 1, pageSize: 50, total: 9273 })).toBe("Showing 51–100 of 9,273")
    expect(showingLine({ page: 185, pageSize: 50, total: 9273 })).toBe("Showing 9,251–9,273 of 9,273")
    expect(showingLine({ page: 0, pageSize: 50, total: 3 })).toBe("Showing 1–3 of 3")
    expect(showingLine({ page: 0, pageSize: 50, total: 0 })).toBe("")
  })
})

describe("giftsCount / numberWord", () => {
  it("counts gifts", () => {
    expect(giftsCount(1)).toBe("1 gift")
    expect(giftsCount(3)).toBe("3 gifts")
    expect(giftsCount(0)).toBe("0 gifts")
    expect(giftsCount(9273)).toBe("9,273 gifts")
  })
  it("writes numbers up to twelve as words", () => {
    expect(numberWord(1)).toBe("one")
    expect(numberWord(11)).toBe("eleven")
    expect(numberWord(12)).toBe("twelve")
    expect(numberWord(13)).toBe("13")
    expect(numberWord(0)).toBe("0")
    expect(numberWord(1204)).toBe("1,204")
  })
})

describe("compactMoney", () => {
  it("is whole dollars below 1,000", () => {
    expect(compactMoney(950)).toBe("$950")
    expect(compactMoney(0)).toBe("$0")
    expect(compactMoney(12.6)).toBe("$13")
  })
  it("is the nearest thousand from 1,000", () => {
    expect(compactMoney(1000)).toBe("$1k")
    expect(compactMoney(455000)).toBe("$455k")
    expect(compactMoney(455499)).toBe("$455k")
    expect(compactMoney(455500)).toBe("$456k")
  })
  it("has one decimal from a million, dropping .0", () => {
    expect(compactMoney(1200000)).toBe("$1.2m")
    expect(compactMoney(2000000)).toBe("$2m")
    expect(compactMoney(2040000)).toBe("$2m")
  })
  it("does not show 1,000k", () => {
    expect(compactMoney(999600)).toBe("$1m")
    expect(compactMoney(999.6)).toBe("$1k")
  })
  it("uses a true minus", () => {
    expect(compactMoney(-9000)).toBe("−$9k")
    expect(compactMoney(-50)).toBe("−$50")
  })
})

describe("gapLabel", () => {
  it("shows the gap or says level", () => {
    expect(gapLabel(4000)).toBe("+$4k")
    expect(gapLabel(-9000)).toBe("−$9k")
    expect(gapLabel(850)).toBe("+$850")
    expect(gapLabel(-120)).toBe("−$120")
    expect(gapLabel(0)).toBe("level")
  })
})

describe("aboutMoney", () => {
  it("rounds to the nearest thousand with 'about' from $1,000", () => {
    expect(aboutMoney(9000)).toBe("about $9,000")
    expect(aboutMoney(8600)).toBe("about $9,000")
    expect(aboutMoney(1000)).toBe("about $1,000")
    expect(aboutMoney(1499)).toBe("about $1,000")
    expect(aboutMoney(1500)).toBe("about $2,000")
    expect(aboutMoney(1234567)).toBe("about $1,235,000")
  })
  it("is exact below $1,000", () => {
    expect(aboutMoney(999)).toBe("$999")
    expect(aboutMoney(640)).toBe("$640")
    expect(aboutMoney(640.4)).toBe("$640")
  })
})
