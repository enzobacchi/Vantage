import { describe, expect, it } from "vitest"

import { buildGiving, compactAmount, spanLine, usuallyGives } from "./giving"
import type { GiftInput, OpenAskInput, PledgeInput } from "./types"

const TODAY = "2026-12-02"

let n = 0
const gift = (date: string | null, amount = 100, over: Partial<GiftInput> = {}): GiftInput => ({
  id: `g${++n}`,
  date,
  amount,
  paymentMethod: null,
  source: null,
  memo: null,
  designation: null,
  thankedAt: null,
  ...over,
})
const build = (
  gifts: GiftInput[],
  extra: { openAsks?: OpenAskInput[]; pledges?: PledgeInput[] } = {}
) => buildGiving({ gifts, openAsks: extra.openAsks ?? [], pledges: extra.pledges ?? [], today: TODAY })

describe("compactAmount", () => {
  it.each([
    [0, "0"],
    [250, "250"],
    [999, "999"],
    [1000, "1k"],
    [1500, "1.5k"],
    [2000, "2k"],
    [9999, "10k"],
    [10000, "10k"],
    [15250, "15k"],
    [25000, "25k"],
    [999499, "999k"],
    [999500, "1m"],
    [1200000, "1.2m"],
    [2000000, "2m"],
    [12500000, "13m"],
  ])("%s -> %s", (input, expected) => {
    expect(compactAmount(input)).toBe(expected)
  })
})

describe("spanLine", () => {
  it("is null with no gifts", () => expect(spanLine([])).toBeNull())
  it("one gift", () => {
    expect(spanLine([gift("2024-05-01")])).toBe("One gift, in 2024")
    expect(spanLine([gift(null)])).toBe("One gift")
  })
  it("several undated gifts", () => {
    expect(spanLine([gift(null), gift(null), gift(null)])).toBe("Three gifts")
  })
  it("all in one year", () => {
    expect(spanLine([gift("2026-01-01"), gift("2026-03-01"), gift(null)])).toBe("Three gifts, all in 2026")
  })
  it("across years", () => {
    const gifts = [2021, 2022, 2023, 2024, 2025, 2026].map((y) => gift(`${y}-06-01`))
    gifts.push(gift("2026-07-01"), gift(null))
    expect(spanLine(gifts)).toBe("Across six years, eight gifts")
  })
  it("two years", () => {
    expect(spanLine([gift("2025-06-01"), gift("2026-06-01")])).toBe("Across two years, two gifts")
  })
})

describe("usuallyGives", () => {
  it("needs three dated gifts", () => {
    expect(usuallyGives([gift("2025-12-01"), gift("2026-12-01")], TODAY)).toBeNull()
    expect(usuallyGives([gift("2025-12-01"), gift("2026-12-01"), gift(null)], TODAY)).toBeNull()
  })
  it("needs two years", () => {
    expect(usuallyGives([gift("2026-01-01"), gift("2026-02-01"), gift("2026-03-01")], TODAY)).toBeNull()
  })
  it("every month", () => {
    // Dec 2025 .. Nov 2026 are the twelve complete months; give in eleven of them.
    const gifts = ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"].map(
      (m) => gift(`${m}-10`)
    )
    expect(usuallyGives(gifts, TODAY)).toBe("Every month")
  })
  it("does not count the current month toward every month", () => {
    const gifts = ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-12"].map(
      (m) => gift(`${m}-10`)
    )
    expect(usuallyGives(gifts, TODAY)).not.toBe("Every month")
  })
  it("a December giver", () => {
    const gifts = [2022, 2023, 2024, 2025].map((y) => gift(`${y}-12-15`))
    expect(usuallyGives(gifts, TODAY)).toBe("In December")
  })
  it("two qualifying months, in calendar order", () => {
    const gifts = [gift("2024-12-01"), gift("2025-12-01"), gift("2024-06-01"), gift("2025-06-01")]
    expect(usuallyGives(gifts, TODAY)).toBe("In June and December")
  })
  it("three or more months, or none, gives null", () => {
    const three = [2024, 2025].flatMap((y) => [gift(`${y}-03-01`), gift(`${y}-06-01`), gift(`${y}-12-01`)])
    expect(usuallyGives(three, TODAY)).toBeNull()
    const none = [gift("2023-01-01"), gift("2024-02-01"), gift("2025-03-01"), gift("2026-04-01")]
    expect(usuallyGives(none, TODAY)).toBeNull()
  })
})

describe("buildGiving", () => {
  it("handles no gifts", () => {
    const g = build([])
    expect(g).toMatchObject({
      total: 0,
      giftCount: 0,
      firstGiftYear: null,
      spanLine: null,
      bars: [],
      barsSummary: null,
      lastGift: null,
      usuallyGives: null,
    })
  })

  it("handles one gift", () => {
    const g = build([gift("2026-03-03", 250)])
    expect(g.total).toBe(250)
    expect(g.giftCount).toBe(1)
    expect(g.firstGiftYear).toBe(2026)
    expect(g.lastGift).toBe("$250 on March 3, 2026")
    expect(g.bars).toEqual([{ year: 2026, total: 250, label: "$250", heightPct: 100, current: true }])
    expect(g.barsSummary).toBe("Giving by year: $250 so far in 2026.")
  })

  it("sums in cents", () => {
    expect(build([gift("2026-01-01", 0.1), gift("2026-01-02", 0.2)]).total).toBe(0.3)
  })

  it("keeps a gap year as a zero bar", () => {
    const g = build([gift("2024-01-01", 1000), gift("2026-01-01", 500)])
    expect(g.bars.map((b) => [b.year, b.total, b.heightPct, b.current])).toEqual([
      [2024, 1000, 100, false],
      [2025, 0, 0, false],
      [2026, 500, 50, true],
    ])
    expect(g.bars[1].label).toBe("$0")
  })

  it("starts at the earliest year within six years", () => {
    const g = build([gift("2015-01-01", 100), gift("2026-01-01", 100)])
    expect(g.bars.map((b) => b.year)).toEqual([2021, 2022, 2023, 2024, 2025, 2026])
    expect(g.firstGiftYear).toBe(2015)
  })

  it("has no bars when the last gift is older than six years", () => {
    const g = build([gift("2019-01-01", 100)])
    expect(g.bars).toEqual([])
    expect(g.barsSummary).toBeNull()
    expect(g.total).toBe(100)
  })

  it("counts an undated gift in the total but not in the bars", () => {
    const g = build([gift("2026-01-01", 100), gift(null, 900)])
    expect(g.total).toBe(1000)
    expect(g.giftCount).toBe(2)
    expect(g.bars).toHaveLength(1)
    expect(g.bars[0].total).toBe(100)
    expect(g.lastGift).toBe("$100 on January 1, 2026")
  })

  it("ignores gifts dated after this year for bars", () => {
    const g = build([gift("2026-01-01", 100), gift("2027-01-01", 5000)])
    expect(g.bars.map((b) => b.year)).toEqual([2026])
  })

  it("gives the smallest non-zero bar at least 2 percent", () => {
    const g = build([gift("2025-01-01", 1), gift("2026-01-01", 100000)])
    expect(g.bars[0].heightPct).toBe(2)
  })

  it("lastGift prefers the larger gift on the same day", () => {
    const g = build([gift("2026-03-03", 100), gift("2026-03-03", 900), gift("2026-01-01", 5000)])
    expect(g.lastGift).toBe("$900 on March 3, 2026")
  })

  it("barsSummary with two and three bars", () => {
    const two = build([gift("2025-01-01", 25000), gift("2026-01-01", 15000)])
    expect(two.barsSummary).toBe("Giving by year: $25,000 in 2025 and $15,000 so far in 2026.")
    const three = build([gift("2024-01-01", 25000), gift("2025-01-01", 100000), gift("2026-01-01", 15000)])
    expect(three.barsSummary).toBe("Giving by year: $25,000 in 2024, $100,000 in 2025, and $15,000 so far in 2026.")
    expect(three.bars.map((b) => b.label)).toEqual(["$25k", "$100k", "$15k"])
  })

  it("sorts open asks and labels them", () => {
    const g = build([], {
      openAsks: [
        { id: "a", title: "No date", amount: 100, expectedDate: null },
        { id: "b", title: "Later", amount: 100, expectedDate: "2027-01-01" },
        { id: "c", title: "  ", amount: 500, expectedDate: "2026-12-31" },
        { id: "d", title: "Sooner big", amount: 900, expectedDate: "2026-12-31" },
        { id: "e", title: "Zero", amount: 0, expectedDate: null },
      ],
    })
    expect(g.openAsks.map((a) => a.id)).toEqual(["d", "c", "b", "a", "e"])
    expect(g.openAsks.map((a) => a.label)).toEqual([
      "Sooner big, $900",
      "Open ask, $500",
      "Later, $100",
      "No date, $100",
      "Zero",
    ])
  })

  it("labels active pledges only", () => {
    const p = (id: string, frequency: string, status = "active"): PledgeInput => ({ id, amount: 500, frequency, status })
    const g = build([], {
      pledges: [
        p("1", "monthly"),
        p("2", "quarterly"),
        p("3", "annual"),
        p("4", "one_time"),
        p("5", "weekly"),
        p("6", "monthly", "cancelled"),
      ],
    })
    expect(g.pledges).toEqual([
      { id: "1", label: "$500 a month" },
      { id: "2", label: "$500 a quarter" },
      { id: "3", label: "$500 a year" },
      { id: "4", label: "$500, one time" },
      { id: "5", label: "$500" },
    ])
  })
})
