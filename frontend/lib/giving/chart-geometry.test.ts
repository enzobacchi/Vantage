import { describe, expect, it } from "vitest"

import {
  axisTicks,
  monthAtSlot,
  monthBarsGeometry,
  nearestMonth,
  niceMax,
  runningTotalGeometry,
} from "./chart-geometry"
import type { MonthRow } from "./trends"

function row(index: number, over: Partial<MonthRow> = {}): MonthRow {
  return {
    label: `M${index}`,
    index,
    thisYear: 0,
    lastYear: 0,
    twoYearsAgo: 0,
    runningThisYear: 0,
    runningLastYear: 0,
    runningTwoYearsAgo: 0,
    finished: true,
    current: false,
    gap: 0,
    ...over,
  }
}

/** The label a tick must show: whole dollars, whole thousands, or millions to one decimal, never rounded. */
function exactLabel(v: number): string {
  if (v < 1000) return `$${v}`
  if (v < 1_000_000) return `$${v / 1000}k`
  return `$${v / 1_000_000}m`
}

describe("niceMax", () => {
  it.each([
    [412860, 500000],
    [84000, 100000],
    [455000, 500000],
    [100000, 100000],
    [100001, 125000],
    [1150000, 1250000],
    [1230000, 1250000],
    [1260000, 1500000],
    [1600000, 2000000],
    [1234, 1500],
    [1000000, 1000000],
    [3, 5],
    [5, 5],
    [6, 10],
    [11, 15],
    [12, 15],
    [26, 30],
    [51, 75],
    [0, 5],
    [-100, 5],
    [Number.NaN, 5],
  ])("%s -> %s", (max, expected) => {
    expect(niceMax(max)).toBe(expected)
  })
  it("is never below the maximum and divides into five whole steps", () => {
    for (const max of [1, 7, 99, 1234, 9999, 45678, 250001, 999999, 5e6, 7.3e7]) {
      const top = niceMax(max)
      expect(top).toBeGreaterThanOrEqual(max)
      expect(Number.isInteger(top / 5)).toBe(true)
      for (const t of axisTicks(max)) expect(t.label).toBe(exactLabel(t.value))
    }
  })
  it("never leaves more than half the axis empty above the maximum", () => {
    // From 5 up (below that the axis stays at $0 to $5 so it is never empty).
    for (const max of [5, 7, 99, 1234, 9999, 45678, 250001, 999999, 1150000, 5e6, 7.3e7]) {
      expect(niceMax(max)).toBeLessThanOrEqual(max * 2)
    }
  })
})

describe("axisTicks", () => {
  it("has six ticks from zero to the nice maximum", () => {
    expect(axisTicks(412860)).toEqual([
      { value: 0, label: "$0" },
      { value: 100000, label: "$100k" },
      { value: 200000, label: "$200k" },
      { value: 300000, label: "$300k" },
      { value: 400000, label: "$400k" },
      { value: 500000, label: "$500k" },
    ])
  })
  it("is never empty", () => {
    expect(axisTicks(0).map((t) => t.label)).toEqual(["$0", "$1", "$2", "$3", "$4", "$5"])
  })
  it("writes millions", () => {
    expect(axisTicks(1230000).map((t) => t.label)).toEqual(["$0", "$250k", "$500k", "$750k", "$1m", "$1.25m"])
  })
  it("writes small thousands to one decimal rather than rounding", () => {
    expect(axisTicks(1234).map((t) => t.label)).toEqual(["$0", "$300", "$600", "$900", "$1.2k", "$1.5k"])
  })
})

describe("runningTotalGeometry", () => {
  const box = { width: 110, height: 100 }
  const rows = Array.from({ length: 12 }, (_, i) =>
    row(i, {
      // Last year ends at 100 (a big December), so the axis is exactly $0 to $100.
      runningLastYear: i === 11 ? 100 : (i + 1) * 5,
      runningTwoYearsAgo: (i + 1) * 2,
      runningThisYear: i <= 3 ? (i + 1) * 10 : null,
      current: i === 3,
    })
  )
  const g = runningTotalGeometry(rows, box)

  it("scales to a nice maximum over all three lines", () => {
    expect(g.yMax).toBe(100)
  })
  it("spaces the twelve months evenly across the width", () => {
    expect(g.monthX).toHaveLength(12)
    expect(g.monthX[0]).toBe(0)
    expect(g.monthX[1]).toBe(10)
    expect(g.monthX[11]).toBe(110)
  })
  it("puts the ticks on the same scale", () => {
    expect(g.ticks.map((t) => [t.value, t.label, t.y])).toEqual([
      [0, "$0", 100],
      [20, "$20", 80],
      [40, "$40", 60],
      [60, "$60", 40],
      [80, "$80", 20],
      [100, "$100", 0],
    ])
  })
  it("draws the lines as path strings", () => {
    expect(g.lastYear.startsWith("M0 95 L10 90 L20 85")).toBe(true)
    expect(g.lastYear.endsWith("L100 45 L110 0")).toBe(true)
    expect(g.twoYearsAgo.startsWith("M0 98 L10 96")).toBe(true)
    expect(g.twoYearsAgo.endsWith("L110 76")).toBe(true)
  })
  it("stops this year's line at the last month with a figure and puts a dot there", () => {
    expect(g.thisYear).toBe("M0 90 L10 80 L20 70 L30 60")
    expect(g.dot).toEqual({ x: 30, y: 60 })
  })
  it("marks the current month and the right-hand ends", () => {
    expect(g.currentX).toBe(30)
    expect(g.ends).toEqual({
      lastYear: { x: 110, y: 0 },
      twoYearsAgo: { x: 110, y: 76 },
    })
  })
  it("has no this-year line or current marker when there is none", () => {
    const none = runningTotalGeometry(
      rows.map((r) => ({ ...r, runningThisYear: null, current: false })),
      box
    )
    expect(none.thisYear).toBe("")
    expect(none.dot).toBeNull()
    expect(none.currentX).toBeNull()
  })
  it("rounds to one decimal", () => {
    const r = [row(0, { runningLastYear: 1 }), row(1, { runningLastYear: 3 })]
    const out = runningTotalGeometry(r, { width: 100, height: 33 })
    // yMax 5: 33 - 1/5*33 = 26.4 ; 33 - 3/5*33 = 13.2
    expect(out.lastYear).toBe("M0 26.4 L100 13.2")
  })
  it("keeps a negative running total on the baseline", () => {
    const out = runningTotalGeometry([row(0, { runningLastYear: -50 }), row(1, { runningLastYear: 10 })], box)
    expect(out.lastYear.startsWith("M0 100")).toBe(true)
  })
  it("copes with no rows and one row", () => {
    const empty = runningTotalGeometry([], box)
    expect(empty.yMax).toBe(5)
    expect(empty.thisYear).toBe("")
    expect(empty.ends.lastYear).toEqual({ x: 0, y: 100 })
    expect(runningTotalGeometry([row(0, { runningLastYear: 5 })], box).monthX).toEqual([0])
  })
})

describe("monthBarsGeometry", () => {
  const box = { width: 120, height: 118 } // twelve slots of 10, plot height 100
  const rows = Array.from({ length: 12 }, (_, i) => row(i))
  rows[0] = row(0, { lastYear: 50, thisYear: 80, gap: 30 })
  rows[1] = row(1, { lastYear: 100, thisYear: 40, gap: -60 })
  rows[2] = row(2, { lastYear: 20, thisYear: 20, gap: 0 })
  rows[3] = row(3, {
    lastYear: 30,
    thisYear: 25,
    finished: false,
    current: true,
    gap: null,
  })
  rows[4] = row(4, {
    lastYear: 10,
    thisYear: null,
    finished: false,
    gap: null,
  })
  rows[5] = row(5, { lastYear: 5, thisYear: -40, gap: -45 })
  const g = monthBarsGeometry(rows, box)

  it("scales to the largest monthly value", () => {
    expect(g.yMax).toBe(100)
    expect(g.baseline).toBe(118)
    expect(g.bars).toHaveLength(12)
  })
  it("draws two bars side by side in each slot, last year on the left", () => {
    const b = g.bars[0]
    expect(b.index).toBe(0)
    expect(b.label).toBe("M0")
    expect(b.lastYear).toEqual({ x: 1.4, y: 68, width: 3.3, height: 50 })
    expect(b.thisYear).toEqual({ x: 5.3, y: 38, width: 3.3, height: 80 })
    // both bars sit inside the slot with room around them
    expect(b.lastYear.x).toBeGreaterThan(0)
    expect((b.thisYear?.x ?? 0) + (b.thisYear?.width ?? 0)).toBeLessThan(10)
  })
  it("moves to the next slot", () => {
    expect(g.bars[1].lastYear.x).toBe(11.4)
    expect(g.bars[1].thisYear?.x).toBe(15.3)
  })
  it("leaves 18px above the tallest bar for the gap text", () => {
    expect(g.bars[1].lastYear.y).toBe(18)
    expect(g.bars[1].gap).toEqual({ x: 15, y: 14, text: "−$60", under: true })
  })
  it("writes the gap above the taller of the pair", () => {
    expect(g.bars[0].gap).toEqual({ x: 5, y: 34, text: "+$30", under: false })
    expect(g.bars[2].gap).toEqual({
      x: 25,
      y: 94,
      text: "level",
      under: false,
    })
  })
  it("has no gap for an unfinished month, and no this-year bar for a month to come", () => {
    expect(g.bars[3].gap).toBeNull()
    expect(g.bars[3].thisYear).not.toBeNull()
    expect(g.bars[4].thisYear).toBeNull()
    expect(g.bars[4].gap).toBeNull()
  })
  it("draws a negative month with no height", () => {
    expect(g.bars[5].thisYear).toMatchObject({ y: 118, height: 0 })
  })
  it("never lets the bars outgrow the plot", () => {
    for (const b of g.bars) {
      expect(b.lastYear.y).toBeGreaterThanOrEqual(18)
      if (b.thisYear) expect(b.thisYear.y).toBeGreaterThanOrEqual(18)
    }
  })
  it("copes with no rows", () => {
    expect(monthBarsGeometry([], box)).toEqual({
      yMax: 5,
      baseline: 118,
      bars: [],
    })
  })
})

describe("nearestMonth", () => {
  const xs = [0, 100, 200, 300]
  it("picks the closest month", () => {
    expect(nearestMonth(10, xs)).toBe(0)
    expect(nearestMonth(160, xs)).toBe(2)
    expect(nearestMonth(299, xs)).toBe(3)
  })
  it("clamps outside the range", () => {
    expect(nearestMonth(-50, xs)).toBe(0)
    expect(nearestMonth(900, xs)).toBe(3)
  })
  it("gives a tie to the earlier month", () => {
    expect(nearestMonth(50, xs)).toBe(0)
    expect(nearestMonth(150, xs)).toBe(1)
  })
  it("is null for an empty list", () => {
    expect(nearestMonth(5, [])).toBeNull()
  })
})

describe("monthAtSlot", () => {
  it("finds the slot under x", () => {
    expect(monthAtSlot(0, 50, 12)).toBe(0)
    expect(monthAtSlot(49.9, 50, 12)).toBe(0)
    expect(monthAtSlot(50, 50, 12)).toBe(1)
    expect(monthAtSlot(275, 50, 12)).toBe(5)
  })
  it("clamps to the first and last slot", () => {
    expect(monthAtSlot(-20, 50, 12)).toBe(0)
    expect(monthAtSlot(5000, 50, 12)).toBe(11)
  })
  it("is null with nothing to find", () => {
    expect(monthAtSlot(10, 50, 0)).toBeNull()
    expect(monthAtSlot(10, 0, 12)).toBeNull()
    expect(monthAtSlot(10, -5, 12)).toBeNull()
  })
})

describe("runningTotalGeometry points", () => {
  it("gives each month's point per line, null for a month still to come", () => {
    const rows = [
      row(0, {
        runningThisYear: 50,
        runningLastYear: 100,
        runningTwoYearsAgo: 0,
      }),
      row(1, {
        runningThisYear: null,
        runningLastYear: 100,
        runningTwoYearsAgo: 50,
      }),
    ]
    const g = runningTotalGeometry(rows, { width: 100, height: 100 })
    expect(g.points).toHaveLength(2)
    expect(g.points[0].thisYear).toEqual({ x: 0, y: 50 })
    expect(g.points[1].thisYear).toBeNull()
    expect(g.points[1].lastYear.x).toBe(100)
    expect(g.points[1].twoYearsAgo.y).toBe(50)
  })
})
