import { describe, expect, it } from "vitest"

import {
  buildSlippingInputs,
  donationSourceLabel,
  flagThanks,
  paymentMethodLabel,
  pickThanks,
  slippingWindow,
  summariseRecentGifts,
  toDay,
  toCents,
  touchpointLabel,
  type GiftRow,
} from "./derive"
import type { TouchpointKind } from "@/lib/meter/rules"

const gift = (id: string, donorId: string, amount: number, date: string): GiftRow => ({ id, donorId, amount, date })

describe("toDay", () => {
  it("keeps the calendar day of a date or timestamp string", () => {
    expect(toDay("2026-11-03")).toBe("2026-11-03")
    expect(toDay("2026-11-03T00:00:00+00:00")).toBe("2026-11-03")
  })
  it("returns null for anything else", () => {
    expect(toDay(null)).toBeNull()
    expect(toDay("")).toBeNull()
    expect(toDay("Nov 3")).toBeNull()
  })
})

describe("toCents", () => {
  it("rounds to whole cents so sums stay exact", () => {
    expect(toCents(0.1) + toCents(0.2)).toBe(30)
    expect(toCents(19.999)).toBe(2000)
    expect(toCents(Number.NaN)).toBe(0)
  })
})

describe("pickThanks", () => {
  it("takes each donor's largest gift in the window and keeps all their gift ids", () => {
    const picked = pickThanks([
      gift("a1", "A", 100, "2026-11-20"),
      gift("a2", "A", 900, "2026-11-22"),
      gift("a3", "A", 50, "2026-11-25"),
      gift("b1", "B", 300, "2026-11-21"),
    ])
    expect(picked).toEqual([
      { donorId: "A", donationIds: ["a1", "a2", "a3"], amount: 900, giftDate: "2026-11-22", donationId: "a2" },
      { donorId: "B", donationIds: ["b1"], amount: 300, giftDate: "2026-11-21", donationId: "b1" },
    ])
  })

  it("breaks a tie on amount with the most recent gift", () => {
    const [only] = pickThanks([gift("x1", "A", 500, "2026-11-20"), gift("x2", "A", 500, "2026-11-24")])
    expect(only).toMatchObject({ donationId: "x2", giftDate: "2026-11-24", amount: 500 })
  })

  it("keeps only the donors with the largest candidate gifts when over the limit", () => {
    const rows = [gift("1", "A", 10, "2026-11-20"), gift("2", "B", 30, "2026-11-20"), gift("3", "C", 20, "2026-11-20")]
    expect(pickThanks(rows, 2).map((p) => p.donorId)).toEqual(["B", "C"])
  })

  it("ignores gifts with no donor", () => {
    expect(pickThanks([{ id: "z", donorId: null, amount: 100, date: "2026-11-20" }])).toEqual([])
  })
})

describe("flagThanks", () => {
  const names = { A: "Ann Lee" }

  it("marks a first gift when nothing else is on record", () => {
    const picked = pickThanks([gift("a1", "A", 250, "2026-11-22")])
    const [c] = flagThanks(picked, [gift("a1", "A", 250, "2026-11-22")], names)
    expect(c).toEqual({
      donorId: "A",
      name: "Ann Lee",
      donationIds: ["a1"],
      amount: 250,
      giftDate: "2026-11-22",
      isFirstGift: true,
      isLargestGift: false,
    })
  })

  it("is not a first gift when an earlier gift sits in the same window", () => {
    const window = [gift("a1", "A", 50, "2026-11-20"), gift("a2", "A", 250, "2026-11-22")]
    const [c] = flagThanks(pickThanks(window), window, names)
    expect(c.isFirstGift).toBe(false)
    expect(c.isLargestGift).toBe(true)
  })

  it("is not a first gift when an older gift exists, and not largest when it is only equal", () => {
    const window = [gift("a2", "A", 250, "2026-11-22")]
    const history = [...window, gift("old", "A", 250, "2025-03-01")]
    const [c] = flagThanks(pickThanks(window), history, names)
    expect(c.isFirstGift).toBe(false)
    expect(c.isLargestGift).toBe(false)
  })

  it("is the largest gift when strictly above every other gift", () => {
    const window = [gift("a2", "A", 251, "2026-11-22")]
    const history = [...window, gift("old", "A", 250, "2025-03-01"), gift("old2", "A", 10, "2024-03-01")]
    expect(flagThanks(pickThanks(window), history, names)[0].isLargestGift).toBe(true)
  })

  it("is not a first gift when a later gift outside the window ids exists", () => {
    const window = [gift("a2", "A", 100, "2026-11-22")]
    const history = [...window, gift("acked", "A", 40, "2026-11-23")]
    expect(flagThanks(pickThanks(window), history, names)[0].isFirstGift).toBe(false)
  })

  it("falls back to a placeholder name", () => {
    const window = [gift("b1", "B", 10, "2026-11-22")]
    expect(flagThanks(pickThanks(window), window, {})[0].name).toBe("Unnamed donor")
  })
})

describe("slippingWindow", () => {
  it("monthly: last gift inside calendar month M-3; annual: last gift in (today-24m, today-12m]", () => {
    expect(slippingWindow("2026-12-02")).toEqual({
      monthly: { since: "2026-09-01", before: "2026-10-01" },
      annual: { after: "2024-12-02", through: "2025-12-02" },
    })
  })
  it("crosses the year boundary", () => {
    expect(slippingWindow("2026-02-28")).toEqual({
      monthly: { since: "2025-11-01", before: "2025-12-01" },
      annual: { after: "2024-02-28", through: "2025-02-28" },
    })
  })
  it("clamps the annual bounds on a leap day", () => {
    expect(slippingWindow("2028-02-29")).toEqual({
      monthly: { since: "2027-11-01", before: "2027-12-01" },
      annual: { after: "2026-02-28", through: "2027-02-28" },
    })
  })
})

describe("buildSlippingInputs", () => {
  it("attaches each donor's gifts and skips gifts without a donor in the list", () => {
    const inputs = buildSlippingInputs(
      [
        { donorId: "A", name: "Ann" },
        { donorId: "B", name: "Bo" },
      ],
      [gift("1", "A", 10, "2026-01-05"), gift("2", "A", 20, "2026-02-05"), gift("3", "C", 5, "2026-01-01")]
    )
    expect(inputs).toEqual([
      {
        donorId: "A",
        name: "Ann",
        gifts: [
          { date: "2026-01-05", amount: 10 },
          { date: "2026-02-05", amount: 20 },
        ],
      },
      { donorId: "B", name: "Bo", gifts: [] },
    ])
  })
})

describe("touchpointLabel", () => {
  const kinds: TouchpointKind[] = [
    { key: "coffee", label: "Coffee or meal", baseType: "meeting", points: 50 },
    { key: "call", label: "Phone call", baseType: "call", points: 15 },
  ]

  it("uses the organisation's label for the kind", () => {
    expect(touchpointLabel(kinds, "call", "call")).toBe("Phone call")
    expect(touchpointLabel(kinds, "coffee", "meeting")).toBe("Coffee or meal")
  })

  it("falls back to the base type when the kind is missing or unknown", () => {
    expect(touchpointLabel(kinds, null, "meeting")).toBe("Meeting")
    expect(touchpointLabel(kinds, "retired_kind", "note")).toBe("Note")
    expect(touchpointLabel(kinds, null, "email")).toBe("Email")
    expect(touchpointLabel([], null, "carrier_pigeon")).toBe("Carrier pigeon")
  })
})

describe("labels", () => {
  it("names payment methods like the donations table", () => {
    expect(paymentMethodLabel("check")).toBe("Check")
    expect(paymentMethodLabel("daf")).toBe("DAF")
    expect(paymentMethodLabel("credit_card")).toBe("Credit card")
    expect(paymentMethodLabel(null)).toBeNull()
    expect(paymentMethodLabel("  ")).toBeNull()
  })

  it("names donation sources", () => {
    expect(donationSourceLabel("quickbooks")).toBe("QuickBooks")
    expect(donationSourceLabel("manual")).toBe("Entered by hand")
    expect(donationSourceLabel("csv_import")).toBe("Import")
    expect(donationSourceLabel("sample")).toBe("Sample data")
    expect(donationSourceLabel("api")).toBeNull()
    expect(donationSourceLabel(null)).toBeNull()
  })
})

describe("summariseRecentGifts", () => {
  const row = (id: string, amount: number, date: string) => ({
    id,
    donorId: `d-${id}`,
    amount,
    date,
    paymentMethod: "check",
    source: "manual",
    campaignId: null,
  })

  it("counts and sums every row to the cent and keeps the three largest", () => {
    const rows = [
      row("1", 0.1, "2026-11-30"),
      row("2", 0.2, "2026-11-30"),
      row("3", 100, "2026-11-28"),
      row("4", 100, "2026-12-01"),
      row("5", 50, "2026-11-29"),
    ]
    const s = summariseRecentGifts(rows)
    expect(s.count).toBe(5)
    expect(s.total).toBe(250.3)
    expect(s.top.map((r) => r.id)).toEqual(["4", "3", "5"])
  })

  it("handles an empty week", () => {
    expect(summariseRecentGifts([])).toEqual({ count: 0, total: 0, top: [] })
  })
})
