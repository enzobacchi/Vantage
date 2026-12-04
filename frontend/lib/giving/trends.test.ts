import { describe, expect, it } from "vitest"

import { compareMetric } from "@/lib/pacing/pacing"

import { resolvePeriod } from "./period"
import { makePacing, makeTrendsPacing, months12 } from "./test-fixtures"
import {
  chartSummary,
  currentMonthNote,
  endLabels,
  fundRows,
  keyNumberRows,
  keyNumbersSubheading,
  legendEntries,
  monthBarsSummary,
  monthNameAt,
  monthRows,
  monthTip,
  monthlyGiversCaption,
  runningTip,
  type MonthRow,
} from "./trends"

const THIS = resolvePeriod("this", "2026-12-03", 1) // 11 months finished, December running
const EARLIER = resolvePeriod(2025, "2026-12-03", 1)

const lastYear = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 84000]
const thisYear = [15, 20, 25, 45, 50, 55, 75, 90, 95, 105, 100, 12000]
const twoYearsAgo = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60]

describe("monthNameAt", () => {
  it("counts from the fiscal year's first month", () => {
    expect(monthNameAt(0, 1)).toBe("January")
    expect(monthNameAt(11, 1)).toBe("December")
    expect(monthNameAt(0, 7)).toBe("July")
    expect(monthNameAt(6, 7)).toBe("January")
    expect(monthNameAt(5, 0)).toBe("June")
  })
})

describe("monthRows", () => {
  const pacing = makePacing({ lastYear, thisYear, twoYearsAgo })
  const rows = monthRows(pacing, THIS)

  it("has twelve rows in fiscal order", () => {
    expect(rows).toHaveLength(12)
    expect(rows[0]).toMatchObject({
      label: "Jan",
      index: 0,
      thisYear: 15,
      lastYear: 10,
      twoYearsAgo: 5,
    })
    expect(rows[11].label).toBe("Dec")
  })
  it("carries the running totals", () => {
    expect(rows[1]).toMatchObject({
      runningThisYear: 35,
      runningLastYear: 30,
      runningTwoYearsAgo: 15,
    })
  })
  it("marks finished and current months", () => {
    expect(rows.filter((r) => r.finished).map((r) => r.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(rows.filter((r) => r.current).map((r) => r.index)).toEqual([11])
  })
  it("has a gap only for finished months", () => {
    expect(rows[0].gap).toBe(5)
    expect(rows[10].gap).toBe(-10)
    expect(rows[11].gap).toBeNull()
  })
  it("leaves months to come with no this-year figures", () => {
    const early = makePacing({ lastYear, thisYear: [1, 2, 3] })
    const r = monthRows(early, resolvePeriod("this", "2026-03-10", 1))
    expect(r[2]).toMatchObject({
      thisYear: 3,
      current: true,
      finished: false,
      gap: null,
    })
    expect(r[3]).toMatchObject({
      thisYear: null,
      runningThisYear: null,
      finished: false,
      current: false,
      gap: null,
    })
    expect(r[1].finished).toBe(true)
  })
  it("has no current month and every month finished for an earlier year", () => {
    const earlier = makePacing({ lastYear, thisYear, fiscalYear: 2025 })
    const r = monthRows(earlier, EARLIER)
    expect(r.every((x) => x.finished && !x.current)).toBe(true)
    expect(r[11].gap).toBe(12000 - 84000)
  })
  it("rounds the gap to cents", () => {
    const p = makePacing({ lastYear: [0.1], thisYear: [0.3] })
    expect(monthRows(p, resolvePeriod("this", "2026-02-10", 1))[0].gap).toBe(0.2)
  })
})

describe("currentMonthNote", () => {
  const rows = monthRows(makePacing({ lastYear, thisYear }), THIS)
  it("states where the current month stands", () => {
    expect(currentMonthNote(rows, THIS, 1)).toBe("December so far: $12,000. Last December brought $84,000 in all.")
  })
  it("uses the fiscal calendar's month names", () => {
    const p = makePacing({
      startMonth: 7,
      lastYear: months12(1),
      thisYear: [1, 1, 1, 1, 1, 500],
    })
    const period = resolvePeriod("this", "2026-12-03", 7)
    // July start: index 5 is December
    expect(currentMonthNote(monthRows(p, period), period, 7)).toBe(
      "December so far: $500. Last December brought $1 in all."
    )
  })
  it("is null for an earlier year or when the month is finished", () => {
    expect(
      currentMonthNote(monthRows(makePacing({ lastYear, thisYear, fiscalYear: 2025 }), EARLIER), EARLIER, 1)
    ).toBeNull()
    const done = resolvePeriod("this", "2026-12-31", 1)
    expect(currentMonthNote(monthRows(makePacing({ lastYear, thisYear }), done), done, 1)).toBeNull()
  })
})

describe("legendEntries", () => {
  it("this year: so far, and the two earlier years at this date", () => {
    const tp = makeTrendsPacing({
      lastYear,
      thisYear,
      raised: { value: 412860, previous: 371000 },
      twoYearsAgoToDate: 300000,
    })
    expect(legendEntries(tp, THIS)).toEqual([
      { key: "thisYear", label: "This year", figure: "$412,860" },
      { key: "lastYear", label: "2025 at this date", figure: "$371,000" },
      { key: "twoYearsAgo", label: "2024 at this date", figure: "$300,000" },
    ])
  })
  it("an earlier year: full-year totals", () => {
    const tp = makeTrendsPacing({
      fiscalYear: 2025,
      twoYearsAgo: months12(301000 / 12),
      lastYear: months12(388000 / 12),
      thisYear: months12(455000 / 12),
    })
    expect(legendEntries(tp, EARLIER)).toEqual([
      { key: "thisYear", label: "2025", figure: "$455,000" },
      { key: "lastYear", label: "2024", figure: "$388,000" },
      { key: "twoYearsAgo", label: "2023", figure: "$301,000" },
    ])
  })
  it("uses fiscal labels", () => {
    const p = resolvePeriod("this", "2026-12-03", 7)
    const tp = makeTrendsPacing({ startMonth: 7, thisYear: [1] })
    expect(legendEntries(tp, p).map((e) => e.label)).toEqual([
      "This year",
      "FY 2025–26 at this date",
      "FY 2024–25 at this date",
    ])
  })
})

describe("endLabels", () => {
  it("this year: the two finished years", () => {
    const tp = makeTrendsPacing({
      lastYear: months12(455000 / 12),
      twoYearsAgo: months12(388000 / 12),
      thisYear,
    })
    expect(endLabels(tp, THIS)).toEqual([
      {
        key: "lastYear",
        text: "2025 · $455k",
        value: tp.pacing.years[1].total,
      },
      {
        key: "twoYearsAgo",
        text: "2024 · $388k",
        value: tp.pacing.years[0].total,
      },
    ])
  })
  it("an earlier year: all three are finished", () => {
    const tp = makeTrendsPacing({
      fiscalYear: 2025,
      twoYearsAgo: months12(1000),
      lastYear: months12(2000),
      thisYear: months12(3000),
    })
    expect(endLabels(tp, EARLIER).map((e) => [e.key, e.text])).toEqual([
      ["lastYear", "2024 · $24k"],
      ["twoYearsAgo", "2023 · $12k"],
      ["thisYear", "2025 · $36k"],
    ])
  })
})

describe("chartSummary", () => {
  it("states the three legend figures and the finished years' totals", () => {
    const tp = makeTrendsPacing({
      lastYear: months12(10000),
      twoYearsAgo: months12(5000),
      thisYear: [1000],
      currentMonthIndex: 0,
      raised: { value: 412860, previous: 371000 },
      twoYearsAgoToDate: 300000,
    })
    const text = chartSummary(tp, THIS)
    expect(text).toBe(
      "Running total by month. This year: $412,860. 2025 at this date: $371,000. 2024 at this date: $300,000. " +
        "2025 finished at $120,000 and 2024 at $60,000."
    )
  })
  it("an earlier year", () => {
    const tp = makeTrendsPacing({
      fiscalYear: 2025,
      twoYearsAgo: months12(1000),
      lastYear: months12(2000),
      thisYear: months12(3000),
    })
    expect(chartSummary(tp, EARLIER)).toBe(
      "Running total by month. 2025 finished at $36,000, 2024 at $24,000 and 2023 at $12,000."
    )
  })
})

describe("monthBarsSummary", () => {
  it("counts months ahead, names the largest shortfall and adds the current-month note", () => {
    const rows = monthRows(makePacing({ lastYear, thisYear }), THIS)
    expect(monthBarsSummary(rows, THIS, 1)).toBe(
      "Month by month, this year against last year. 6 of 11 finished months were ahead of last year. " +
        "The largest shortfall was November, $10 under last year. " +
        "December so far: $12,000. Last December brought $84,000 in all."
    )
  })
  it("says so when no month has finished", () => {
    const early = resolvePeriod("this", "2026-01-10", 1)
    const rows = monthRows(makePacing({ lastYear, thisYear: [5], currentMonthIndex: 0 }), early)
    expect(monthBarsSummary(rows, early, 1)).toBe(
      "Month by month, this year against last year. No month has finished yet. January so far: $5. Last January brought $10 in all."
    )
  })
  it("handles all ahead and one month", () => {
    const p = resolvePeriod("this", "2026-02-10", 1)
    const rows = monthRows(makePacing({ lastYear: [1, 1], thisYear: [5, 5], currentMonthIndex: 1 }), p)
    expect(monthBarsSummary(rows, p, 1)).toContain("1 of 1 finished month was ahead of last year.")
    expect(monthBarsSummary(rows, p, 1)).not.toContain("shortfall")
  })
})

describe("keyNumberRows", () => {
  const pacing = makePacing({ thisYear: [1] })
  pacing.metrics.donors = compareMetric(1284, 1212)
  pacing.metrics.giftsPerDonor = compareMetric(2.34, 2.25)
  pacing.metrics.averageGift = compareMetric(142.4, 139.2)
  pacing.metrics.medianGift = compareMetric(75, 80)
  const rows = keyNumberRows({
    pacing,
    newDonors: { value: 186, previous: 186 },
    monthlyGivers: { value: 148, previous: 0 },
  })

  it("is in the spec's order with its labels", () => {
    expect(rows.map((r) => [r.key, r.label])).toEqual([
      ["donors", "Donors who gave"],
      ["newDonors", "New donors"],
      ["giftsPerDonor", "Gifts per donor"],
      ["averageGift", "Average gift"],
      ["medianGift", "Median gift"],
      ["monthlyGivers", "People giving monthly"],
    ])
  })
  it("formats values and previous values", () => {
    expect(rows.map((r) => [r.value, r.previous])).toEqual([
      ["1,284", "1,212"],
      ["186", "186"],
      ["2.3", "2.3"],
      ["$142", "$139"],
      ["$75", "$80"],
      ["148", "0"],
    ])
  })
  it("writes the change in the measure's own unit", () => {
    expect(rows[0].change).toBe("+72")
    expect(rows[1].change).toBe("No change")
    expect(rows[2].change).toBe("No change") // 2.3 against 2.3 as shown
    expect(rows[3].change).toBe("+$3")
    expect(rows[4].change).toBe("−$5")
    expect(rows[5].change).toBe("—")
  })
  it("shows a ratio change to one decimal, and a count drop with a true minus", () => {
    const p = makePacing({ thisYear: [1] })
    p.metrics.giftsPerDonor = compareMetric(2.4, 2.3)
    p.metrics.donors = compareMetric(1000, 1234)
    const r = keyNumberRows({
      pacing: p,
      newDonors: null,
      monthlyGivers: null,
    })
    expect(r.find((x) => x.key === "giftsPerDonor")?.change).toBe("+0.1")
    expect(r.find((x) => x.key === "donors")?.change).toBe("−234")
  })
  it("leaves out the rows whose input is missing", () => {
    const r = keyNumberRows({ pacing, newDonors: null, monthlyGivers: null })
    expect(r.map((x) => x.key)).toEqual(["donors", "giftsPerDonor", "averageGift", "medianGift"])
  })
  it("shows a dash when last year has nothing", () => {
    const p = makePacing({ thisYear: [1] })
    p.metrics.donors = compareMetric(10, 0)
    p.metrics.medianGift = compareMetric(10, 0)
    const r = keyNumberRows({
      pacing: p,
      newDonors: null,
      monthlyGivers: null,
    })
    expect(r.find((x) => x.key === "donors")?.change).toBe("—")
    expect(r.find((x) => x.key === "medianGift")?.change).toBe("—")
  })
})

describe("monthlyGiversCaption / keyNumbersSubheading", () => {
  it("names the three months", () => {
    expect(monthlyGiversCaption(["2026-09-01", "2026-10-01", "2026-11-01"])).toBe(
      "People giving monthly gave in each of September, October and November."
    )
  })
  it("says what the table is against", () => {
    expect(keyNumbersSubheading(THIS)).toBe("Against the same date last year")
    expect(keyNumbersSubheading(resolvePeriod(2025, "2026-12-03", 1))).toBe("Against 2024")
    expect(keyNumbersSubheading(resolvePeriod(2025, "2026-12-03", 7))).toBe("Against FY 2024–25")
  })
})

describe("fundRows", () => {
  const f = (n: number, total: number, gifts = 1) => ({
    fundId: `f${n}`,
    name: `Fund ${n}`,
    total,
    gifts,
  })

  it("shows the six largest, then everything else, then no fund", () => {
    const out = fundRows([
      f(1, 100),
      f(2, 700),
      f(3, 300),
      f(4, 600),
      f(5, 500),
      f(6, 400),
      f(7, 50),
      f(8, 30),
      { fundId: null, name: null, total: 200, gifts: 4 },
    ])
    expect(out.map((r) => [r.kind, r.label, r.total, r.gifts])).toEqual([
      ["fund", "Fund 2", 700, 1],
      ["fund", "Fund 4", 600, 1],
      ["fund", "Fund 5", 500, 1],
      ["fund", "Fund 6", 400, 1],
      ["fund", "Fund 3", 300, 1],
      ["fund", "Fund 1", 100, 1],
      ["rest", "Everything else", 80, 2],
      ["none", "No fund yet", 200, 4],
    ])
    expect(out[0].share).toBe(1)
    expect(out[6].share).toBeCloseTo(80 / 700)
    expect(out[0].key).toBe("f2")
    expect(out[6].key).toBe("rest")
    expect(out[7].key).toBe("none")
  })
  it("has no rest row for six funds or fewer", () => {
    const out = fundRows([f(1, 10), f(2, 20)])
    expect(out.map((r) => r.kind)).toEqual(["fund", "fund"])
  })
  it("has no 'No fund yet' row when no unfunded gift exists", () => {
    expect(fundRows([f(1, 10), { fundId: null, name: null, total: 0, gifts: 0 }]).map((r) => r.kind)).toEqual(["fund"])
  })
  it("names a fund that no longer exists", () => {
    const out = fundRows([{ fundId: "x", name: null, total: 5, gifts: 1 }])
    expect(out[0].label).toBe("A fund that no longer exists")
    expect(out[0].kind).toBe("fund")
  })
  it("sizes 'No fund yet' against the largest row shown", () => {
    const out = fundRows([f(1, 100), { fundId: null, name: null, total: 400, gifts: 2 }])
    expect(out.map((r) => r.share)).toEqual([0.25, 1])
  })
  it("returns nothing for nothing", () => {
    expect(fundRows([])).toEqual([])
  })
})

describe("runningTip / monthTip", () => {
  const rows = monthRows(makePacing({ lastYear, thisYear }), THIS)
  const march = rows[2] // finished, gap -5? 25 vs 30
  const dec = rows[11] // current, unfinished
  const PAST = EARLIER

  it("running tip for a finished month", () => {
    const tip = runningTip(march, THIS, 1)
    expect(tip.title).toBe("End of March")
    expect(tip.lines.map((l) => l.label)).toEqual(["This year", THIS.labels.lastYear, THIS.labels.twoYearsAgo])
    expect(tip.lines[0]).toEqual({
      label: "This year",
      value: "$60",
      strong: true,
    })
    expect(tip.lines[1].strong).toBeUndefined()
  })
  it("running tip for the current month, and for a month to come", () => {
    expect(runningTip(dec, THIS, 1).title).toBe("December so far")
    const future: MonthRow = {
      ...march,
      finished: false,
      current: false,
      runningThisYear: null,
    }
    const tip = runningTip(future, THIS, 1)
    expect(tip.title).toBe("March")
    expect(tip.lines.map((l) => l.label)).toEqual([THIS.labels.lastYear, THIS.labels.twoYearsAgo])
  })
  it("running tip uses the year labels for a past year", () => {
    const past = monthRows(makePacing({ lastYear, thisYear, fiscalYear: 2025 }), PAST)
    expect(runningTip(past[2], PAST, 1).lines[0].label).toBe(PAST.labels.thisYear)
  })
  it("month tip for a finished month under, over and level", () => {
    const under = monthTip({ ...march, thisYear: 25, lastYear: 35000 + 25, gap: -35000 }, THIS, 1)
    expect(under.title).toBe("March")
    expect(under.lines[0]).toEqual({
      label: "This year",
      value: "$25",
      strong: true,
    })
    expect(under.lines[2]).toEqual({
      label: "Change",
      value: "$35,000 under last year",
    })
    expect(monthTip({ ...march, gap: 12000 }, THIS, 1).lines[2].value).toBe("$12,000 over last year")
    expect(monthTip({ ...march, gap: 0 }, THIS, 1).lines[2].value).toBe("Same as last year")
  })
  it("month tip for the current month makes no over or under claim", () => {
    const tip = monthTip(dec, THIS, 1)
    expect(tip.title).toBe("December so far")
    expect(tip.lines).toEqual([
      { label: "This year", value: "$12,000", strong: true },
      { label: "All of last December", value: "$84,000" },
    ])
  })
  it("month tip for a month to come shows last year only, with a past year's label", () => {
    const future: MonthRow = {
      ...march,
      finished: false,
      current: false,
      thisYear: null,
      gap: null,
    }
    const tip = monthTip(future, PAST, 1)
    expect(tip.title).toBe("March")
    expect(tip.lines).toEqual([{ label: PAST.labels.lastYear, value: "$30" }])
  })
  it("a finished month with no this-year value shows no change line", () => {
    const tip = monthTip({ ...march, thisYear: null, gap: null }, THIS, 1)
    expect(tip.lines.map((l) => l.label)).toEqual([THIS.labels.lastYear])
  })
})
