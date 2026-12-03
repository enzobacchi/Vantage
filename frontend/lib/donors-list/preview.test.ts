import { describe, expect, it } from "vitest"

import { DEFAULT_TOUCHPOINT_KINDS } from "@/lib/meter/rules"
import { previewLine } from "./preview"
import type { PreviewLineInput } from "./types"

const TODAY = "2026-12-03"

function input(over: Partial<PreviewLineInput> = {}): PreviewLineInput {
  return {
    donorId: "d1",
    name: "Dana Reyes",
    today: TODAY,
    stand: "giving",
    meter: null,
    kinds: DEFAULT_TOUCHPOINT_KINDS,
    recentGifts: [],
    lastGift: null,
    firstGift: null,
    givenThisYear: 0,
    lastTouchpoint: null,
    ...over,
  }
}

/** Gifts in nine months in a row, the newest three months before today's: Home's "monthly stopped". */
const monthlyStopped = Array.from({ length: 36 }, (_, i) => {
  const total = 2026 * 12 + 11 - 3 - i
  const y = Math.floor(total / 12)
  const m = total - y * 12 + 1
  return { date: `${y}-${String(m).padStart(2, "0")}-05`, amount: 100 }
})

describe("previewLine", () => {
  it("a. a full meter says Home's ready line", () => {
    expect(
      previewLine(
        input({
          meter: { fill: 95, capacity: 80 },
          lastGift: { date: "2025-12-18", amount: 50000 },
          stand: "giving",
        })
      )
    ).toBe("The meter is full, 80 of 80. Last gift was $50,000 in December 2025.")
  })
  it("a. a full meter with no gift", () => {
    expect(previewLine(input({ meter: { fill: 80, capacity: 80 }, stand: "none" }))).toBe(
      "The meter is full, 80 of 80. No gift on record yet."
    )
  })
  it("b. a monthly giver who stopped", () => {
    expect(previewLine(input({ stand: "slipping", recentGifts: monthlyStopped }))).toBe(
      "Gave every month for three years. October and November did not arrive."
    )
  })
  it("c. new with an amount", () => {
    expect(
      previewLine(
        input({ stand: "new", firstGift: { date: "2026-11-28", amount: 250 }, lastGift: { date: "2026-11-28", amount: 250 } })
      )
    ).toBe("A first gift of $250 arrived on November 28.")
  })
  it("c. new without an amount", () => {
    expect(previewLine(input({ stand: "new", firstGift: { date: "2026-11-28", amount: null } }))).toBe(
      "A first gift arrived on November 28."
    )
  })
  it("d. no gifts yet", () => {
    expect(previewLine(input({ stand: "none" }))).toBe("No gift on record yet.")
  })
  it("d. no gifts yet, with a touchpoint", () => {
    expect(
      previewLine(input({ stand: "none", lastTouchpoint: { label: "Coffee", date: "2026-11-02" } }))
    ).toBe("No gift on record yet. The last touchpoint was a coffee on November 2.")
    expect(
      previewLine(input({ stand: "none", lastTouchpoint: { label: "Email", date: "2025-11-02" } }))
    ).toBe("No gift on record yet. The last touchpoint was an email on November 2, 2025.")
  })
  it("e. close to ready, one touchpoint would fill it", () => {
    expect(previewLine(input({ meter: { fill: 100, capacity: 150 } }))).toBe(
      "One coffee or meal from ready. The meter is at 100 of 150."
    )
  })
  it("e. close to ready, no single touchpoint would fill it", () => {
    expect(previewLine(input({ meter: { fill: 100, capacity: 150 }, kinds: [] }))).toBe(
      "Close to ready. The meter is at 100 of 150."
    )
  })
  it("f. slipping by date, a yearly giver who skipped", () => {
    expect(
      previewLine(
        input({
          stand: "slipping",
          recentGifts: [
            { date: "2024-08-10", amount: 300 },
            { date: "2025-08-10", amount: 300 },
          ],
          lastGift: { date: "2025-08-10", amount: 300 },
        })
      )
    ).toBe("Gave two years running. Nothing has arrived since August 2025.")
  })
  it("f. slipping by date, otherwise", () => {
    expect(
      previewLine(
        input({
          stand: "slipping",
          recentGifts: [{ date: "2025-08-10", amount: 300 }],
          lastGift: { date: "2025-08-10", amount: 300 },
        })
      )
    ).toBe("Nothing has arrived since August 2025. The last gift was $300.")
  })
  it("g. gone quiet", () => {
    expect(previewLine(input({ stand: "quiet", lastGift: { date: "2024-03-09", amount: 75 } }))).toBe(
      "Gone quiet. The last gift was $75 in March 2024."
    )
  })
  it("h. giving, with a gift this year", () => {
    expect(
      previewLine(input({ givenThisYear: 2200, lastGift: { date: "2026-11-15", amount: 200 } }))
    ).toBe("Has given $2,200 this year. The last gift was $200 on November 15.")
  })
  it("h. giving, nothing this year", () => {
    expect(previewLine(input({ lastGift: { date: "2025-11-20", amount: 1000 } }))).toBe(
      "The last gift was $1,000 in November 2025."
    )
  })
  it("h. giving with no gift at all", () => {
    expect(previewLine(input())).toBe("No gift on record yet.")
  })

  describe("precedence", () => {
    it("a full meter beats new", () => {
      expect(
        previewLine(
          input({
            stand: "new",
            meter: { fill: 80, capacity: 80 },
            firstGift: { date: "2026-11-28", amount: 250 },
            lastGift: { date: "2026-11-28", amount: 250 },
          })
        )
      ).toBe("The meter is full, 80 of 80. Last gift was $250 in November 2026.")
    })
    it("monthly stopped beats close to ready", () => {
      expect(
        previewLine(input({ stand: "slipping", meter: { fill: 100, capacity: 150 }, recentGifts: monthlyStopped }))
      ).toBe("Gave every month for three years. October and November did not arrive.")
    })
    it("a monthly pattern in the gifts does not speak when the label is not Slipping away", () => {
      expect(
        previewLine(
          input({
            stand: "giving",
            recentGifts: monthlyStopped,
            givenThisYear: 800,
            lastGift: { date: "2026-11-20", amount: 100 },
          })
        )
      ).toBe("Has given $800 this year. The last gift was $100 on November 20.")
    })
    it("new beats close to ready", () => {
      expect(
        previewLine(
          input({ stand: "new", meter: { fill: 100, capacity: 150 }, firstGift: { date: "2026-11-28", amount: 250 } })
        )
      ).toBe("A first gift of $250 arrived on November 28.")
    })
    it("close to ready beats slipping by date", () => {
      expect(
        previewLine(
          input({ stand: "slipping", meter: { fill: 100, capacity: 150 }, lastGift: { date: "2025-08-10", amount: 300 } })
        )
      ).toBe("One coffee or meal from ready. The meter is at 100 of 150.")
    })
  })
})
