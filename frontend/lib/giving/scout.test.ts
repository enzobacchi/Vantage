import { describe, expect, it } from "vitest"

import { resolvePeriod } from "./period"
import { trendsSummary } from "./scout"
import { makeTrendsPacing, months12 } from "./test-fixtures"

const THIS = resolvePeriod("this", "2026-12-03", 1) // eleven months finished
const EARLIER = resolvePeriod(2025, "2026-12-03", 1)

/** Eleven finished months of 10,000 last year; `thisYear` overrides month by month. */
function current(over: Record<number, number> = {}, base = 15000, raised = { value: 1000, previous: 900 }) {
  const thisYear = months12(base)
  for (const [i, v] of Object.entries(over)) thisYear[Number(i)] = v
  return makeTrendsPacing({ lastYear: months12(10000), thisYear, raised })
}
const FIRST = "You are $100 ahead of this date last year, up 11%."

describe("first sentence, this year so far", () => {
  const say = (value: number, previous: number) =>
    trendsSummary(makeTrendsPacing({ raised: { value, previous }, thisYear: [1] }), THIS, 1)

  it("nothing this year and nothing last year", () => {
    expect(say(0, 0)).toBe("No gifts have arrived yet this year.")
  })
  it("nothing last year to this date: nothing follows", () => {
    expect(
      trendsSummary(
        makeTrendsPacing({ raised: { value: 48200, previous: 0 }, lastYear: months12(0), thisYear: months12(100) }),
        THIS,
        1
      )
    ).toBe("$48,200 has arrived so far this year. There is nothing at this date last year to compare it with.")
  })
  it("ahead", () => {
    expect(say(412860, 371000)).toBe("You are $41,860 ahead of this date last year, up 11%.")
  })
  it("behind", () => {
    expect(say(296000, 308300)).toBe("You are $12,300 behind this date last year, down 4%.")
  })
  it("the same to the dollar", () => {
    expect(say(371000, 371000)).toBe("You are level with this date last year, at $371,000.")
    expect(say(371000.2, 371000)).toBe("You are level with this date last year, at $371,000.")
  })
  it("leaves out a percentage that rounds to zero", () => {
    expect(say(1000100, 1000000)).toBe("You are $100 ahead of this date last year.")
    expect(say(999900, 1000000)).toBe("You are $100 behind this date last year.")
  })
  it("rounds the percentage to a whole number", () => {
    expect(say(1114, 1000)).toBe("You are $114 ahead of this date last year, up 11%.")
    expect(say(1116, 1000)).toBe("You are $116 ahead of this date last year, up 12%.")
  })
  it("says nothing about a negative or empty year as a gift", () => {
    expect(say(-5, 0)).toBe("No gifts have arrived yet this year.")
  })
})

describe("second sentence", () => {
  it("all beat", () => {
    expect(trendsSummary(current(), THIS, 1)).toBe(`${FIRST} All eleven finished months beat last year.`)
  })
  it("none beat", () => {
    expect(trendsSummary(current({}, 5000), THIS, 1)).toBe(`${FIRST} None of the eleven finished months beat last year.`)
  })
  it("some beat", () => {
    expect(trendsSummary(current({ 10: 1000 }), THIS, 1)).toContain(" Ten of the eleven finished months beat last year.")
    expect(trendsSummary(current({ 10: 1000, 9: 1000, 8: 1000 }), THIS, 1)).toContain(
      " Eight of the eleven finished months beat last year."
    )
  })
  it("a tie is not a beat", () => {
    expect(trendsSummary(current({ 3: 10000 }), THIS, 1)).toContain(" Ten of the eleven finished months beat last year.")
    expect(trendsSummary(current({}, 10000), THIS, 1)).toContain(" None of the eleven finished months beat last year.")
  })
  it("needs two finished months", () => {
    const jan31 = resolvePeriod("this", "2026-01-31", 1) // one finished month
    const tp = makeTrendsPacing({ lastYear: months12(10000), thisYear: [15000], currentMonthIndex: 0, raised: { value: 1000, previous: 900 } })
    expect(trendsSummary(tp, jan31, 1)).toBe(FIRST)
    const feb28 = resolvePeriod("this", "2026-02-28", 1)
    const two = makeTrendsPacing({ lastYear: months12(10000), thisYear: [15000, 15000], currentMonthIndex: 1, raised: { value: 1000, previous: 900 } })
    expect(trendsSummary(two, feb28, 1)).toBe(`${FIRST} All two finished months beat last year.`)
    const jan1 = resolvePeriod("this", "2026-01-05", 1) // none finished
    expect(trendsSummary(tp, jan1, 1)).toBe(FIRST)
  })
  it("needs last year to have had gifts in those months", () => {
    const tp = makeTrendsPacing({
      lastYear: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 84000],
      thisYear: months12(500),
      raised: { value: 1000, previous: 900 },
    })
    expect(trendsSummary(tp, THIS, 1)).toBe(FIRST)
  })
})

describe("third sentence", () => {
  it("exactly one finished month under: it is the one", () => {
    expect(trendsSummary(current({ 10: 1000 }), THIS, 1)).toBe(
      `${FIRST} Ten of the eleven finished months beat last year. November is the one that came in under, by about $9,000.`
    )
  })
  it("more than one: the furthest, by the largest shortfall", () => {
    expect(trendsSummary(current({ 9: 1000, 10: 8000 }), THIS, 1)).toBe(
      `${FIRST} Nine of the eleven finished months beat last year. October was furthest under, by about $9,000.`
    )
  })
  it("an equal shortfall names the earlier month", () => {
    expect(trendsSummary(current({ 4: 5000, 8: 5000 }), THIS, 1)).toContain("May was furthest under, by about $5,000.")
  })
  it("rounds the shortfall: exact below $1,000, about from $1,000", () => {
    const by = (short: number) => trendsSummary(current({ 10: 10000 - short }), THIS, 1)
    expect(by(999)).toContain("November is the one that came in under, by $999.")
    expect(by(1000)).toContain("by about $1,000.")
    expect(by(1499)).toContain("by about $1,000.")
    expect(by(1500)).toContain("by about $2,000.")
    expect(by(1)).toContain("by $1.")
  })
  it("a month that only tied has no third sentence", () => {
    const text = trendsSummary(current({ 10: 10000 }), THIS, 1)
    expect(text).toBe(`${FIRST} Ten of the eleven finished months beat last year.`)
    expect(trendsSummary(current({ 9: 10000, 10: 10000 }), THIS, 1)).toBe(
      `${FIRST} Nine of the eleven finished months beat last year.`
    )
  })
  it("one tied and one under: the under one is named as furthest", () => {
    expect(trendsSummary(current({ 2: 10000, 6: 7000 }), THIS, 1)).toContain(
      "Nine of the eleven finished months beat last year. July was furthest under, by about $3,000."
    )
  })
  it("none when all beat or none beat", () => {
    expect(trendsSummary(current(), THIS, 1)).not.toContain("under")
    expect(trendsSummary(current({}, 5000), THIS, 1)).not.toContain("under")
  })
  it("ignores the unfinished month", () => {
    // December so far is far below last December's 10,000 but is not a finished month
    expect(trendsSummary(current({ 11: 5 }), THIS, 1)).toBe(`${FIRST} All eleven finished months beat last year.`)
  })
})

describe("a July fiscal year", () => {
  it("names months from July and says FY labels in the earlier-year wording", () => {
    const now = resolvePeriod("this", "2026-12-03", 7) // Jul–Nov finished
    const tp = makeTrendsPacing({
      startMonth: 7,
      lastYear: months12(10000),
      thisYear: [15000, 15000, 15000, 1000, 15000, 100],
      currentMonthIndex: 5,
      raised: { value: 1000, previous: 900 },
    })
    expect(trendsSummary(tp, now, 7)).toBe(
      `${FIRST} Four of the five finished months beat last year. October is the one that came in under, by about $9,000.`
    )

    const earlier = resolvePeriod(2025, "2026-12-03", 7)
    const past = makeTrendsPacing({
      startMonth: 7,
      fiscalYear: 2025,
      lastYear: months12(10000),
      thisYear: [15000, 15000, 15000, 15000, 1000, 15000, 15000, 15000, 15000, 15000, 15000, 15000],
      raised: { value: 150000, previous: 120000 },
    })
    expect(trendsSummary(past, earlier, 7)).toBe(
      "FY 2025–26 finished $30,000 ahead of FY 2024–25, up 25%. " +
        "Eleven of the twelve months beat FY 2024–25. November was the one that came in under, by about $9,000."
    )
  })
})

describe("an earlier year", () => {
  const tpFor = (over: Record<number, number>, raised: { value: number; previous: number }, base = 15000) => {
    const thisYear = months12(base)
    for (const [i, v] of Object.entries(over)) thisYear[Number(i)] = v
    return makeTrendsPacing({ fiscalYear: 2025, lastYear: months12(10000), thisYear, raised })
  }
  it("ahead", () => {
    expect(trendsSummary(tpFor({}, { value: 455000, previous: 413140 }), EARLIER, 1)).toBe(
      "2025 finished $41,860 ahead of 2024, up 10%. All twelve months beat 2024."
    )
  })
  it("behind", () => {
    expect(trendsSummary(tpFor({}, { value: 296000, previous: 308300 }), EARLIER, 1)).toBe(
      "2025 finished $12,300 behind 2024, down 4%. All twelve months beat 2024."
    )
  })
  it("level", () => {
    expect(trendsSummary(tpFor({}, { value: 455000, previous: 455000 }), EARLIER, 1)).toBe(
      "2025 finished level with 2024, at $455,000. All twelve months beat 2024."
    )
  })
  it("nothing to compare with: nothing follows", () => {
    expect(trendsSummary(tpFor({}, { value: 455000, previous: 0 }), EARLIER, 1)).toBe(
      "2025 brought in $455,000. There is nothing in 2024 to compare it with."
    )
  })
  it("no gifts in either year", () => {
    expect(trendsSummary(tpFor({}, { value: 0, previous: 0 }), EARLIER, 1)).toBe("No gifts arrived in 2025.")
  })
  it("some months beat, one under", () => {
    expect(trendsSummary(tpFor({ 10: 1000 }, { value: 455000, previous: 413140 }), EARLIER, 1)).toBe(
      "2025 finished $41,860 ahead of 2024, up 10%. Eleven of the twelve months beat 2024. " +
        "November was the one that came in under, by about $9,000."
    )
  })
  it("several under, and none", () => {
    expect(trendsSummary(tpFor({ 9: 1000, 10: 8000 }, { value: 455000, previous: 413140 }), EARLIER, 1)).toContain(
      "Ten of the twelve months beat 2024. October was furthest under, by about $9,000."
    )
    expect(trendsSummary(tpFor({}, { value: 455000, previous: 413140 }, 5000), EARLIER, 1)).toContain(
      "None of the twelve months beat 2024."
    )
  })
})
