/**
 * Numbers for the two Trends charts. The React components only draw what this
 * returns: positions, path strings and axis steps. Coordinates are rounded to
 * one decimal. Pure.
 */

import { gapLabel } from "./format"
import type { MonthRow } from "./trends"

export interface Box {
  width: number
  height: number
}

/** Room kept above the tallest month bar for the gap text. */
const BAR_HEADROOM = 18
/** Space between the gap text and the top of the taller bar. */
const GAP_TEXT_OFFSET = 4
/** Shares of a month's slot: empty space on each side, between the two bars. */
const SLOT_PAD = 0.14
const SLOT_BETWEEN = 0.06

const round1 = (n: number): number => Math.round(n * 10) / 10
const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n))

/**
 * An axis label: whole dollars, thousands to one decimal, millions to two
 * ("$750", "$1.2k", "$125k", "$1.25m"). Only ever given a value `tickIsExact` accepts,
 * so nothing is rounded.
 */
function axisMoney(value: number): string {
  if (value < 1000) return `$${value}`
  if (value < 1_000_000) return `$${value / 1000}k`
  return `$${value / 1_000_000}m`
}

/** True when `axisMoney` writes this tick exactly. */
function tickIsExact(value: number): boolean {
  if (value < 1000) return Number.isInteger(value)
  if (value < 1_000_000) return value % 100 === 0
  return value % 10_000 === 0
}

/**
 * A round top for the axis that splits into five equal steps, as close above the
 * maximum as a clean step allows. A step is 1, 1.5, 2, 2.5, 3, 4, 5, 6 or 8 times a
 * power of ten, kept only when every tick is a value `axisMoney` writes exactly.
 * 412,860 gives 500,000; 84,000 gives 100,000; 1,150,000 gives 1,250,000 (the old
 * 1-2-5 steps gave 2,500,000 and left half the chart empty). Nothing, or a negative,
 * gives 5 so the axis is never empty.
 */
export function niceMax(max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 5
  for (let e = 0; e <= 15; e++) {
    const power = 10 ** e
    for (const base of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8]) {
      const step = base * power
      if (step * 5 < max - 1e-9) continue
      if ([1, 2, 3, 4, 5].every((i) => tickIsExact(step * i))) return step * 5
    }
  }
  return max
}

/** Six ticks from $0 to `niceMax(max)`. */
export function axisTicks(max: number): { value: number; label: string }[] {
  const top = niceMax(max)
  const step = top / 5
  return Array.from({ length: 6 }, (_, i) => ({
    value: i * step,
    label: axisMoney(i * step),
  }))
}

/** The index of the month whose x is closest to `x`; ties go to the earlier month. Null for no months. */
export function nearestMonth(x: number, monthX: readonly number[]): number | null {
  if (monthX.length === 0) return null
  let best = 0
  for (let i = 1; i < monthX.length; i++) {
    if (Math.abs(monthX[i] - x) < Math.abs(monthX[best] - x)) best = i
  }
  return best
}

/** The bar slot under `x`, kept within the first and last slot. Null when there is no slot. */
export function monthAtSlot(x: number, slotWidth: number, count: number): number | null {
  if (count <= 0 || !(slotWidth > 0)) return null
  return clamp(Math.floor(x / slotWidth), 0, count - 1)
}

export interface RunningTotalGeometry {
  yMax: number
  ticks: { value: number; label: string; y: number }[]
  monthX: number[]
  /** Each month's point on each line; `thisYear` is null for a month still to come. */
  points: {
    thisYear: { x: number; y: number } | null
    lastYear: { x: number; y: number }
    twoYearsAgo: { x: number; y: number }
  }[]
  /** SVG path `d` strings. */
  thisYear: string
  lastYear: string
  twoYearsAgo: string
  dot: { x: number; y: number } | null
  currentX: number | null
  ends: {
    lastYear: { x: number; y: number }
    twoYearsAgo: { x: number; y: number }
  }
}

function path(points: { x: number; y: number }[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ")
}

export function runningTotalGeometry(rows: MonthRow[], box: Box): RunningTotalGeometry {
  let largest = 0
  for (const r of rows) {
    largest = Math.max(largest, r.runningLastYear, r.runningTwoYearsAgo, r.runningThisYear ?? 0)
  }
  const yMax = niceMax(largest)
  const yOf = (v: number): number => round1(clamp(box.height - (v / yMax) * box.height, 0, box.height))
  const xOf = (i: number): number => (rows.length > 1 ? round1((i * box.width) / (rows.length - 1)) : 0)

  const monthX = rows.map((_, i) => xOf(i))
  const thisYearPoints = rows.flatMap((r, i) =>
    r.runningThisYear === null ? [] : [{ x: xOf(i), y: yOf(r.runningThisYear) }]
  )
  const lastIndex = rows.length - 1
  const endOf = (pick: (r: MonthRow) => number): { x: number; y: number } =>
    lastIndex >= 0 ? { x: xOf(lastIndex), y: yOf(pick(rows[lastIndex])) } : { x: 0, y: yOf(0) }
  const currentIndex = rows.findIndex((r) => r.current)

  return {
    yMax,
    ticks: axisTicks(largest).map((t) => ({ ...t, y: yOf(t.value) })),
    monthX,
    points: rows.map((r, i) => ({
      thisYear: r.runningThisYear === null ? null : { x: xOf(i), y: yOf(r.runningThisYear) },
      lastYear: { x: xOf(i), y: yOf(r.runningLastYear) },
      twoYearsAgo: { x: xOf(i), y: yOf(r.runningTwoYearsAgo) },
    })),
    thisYear: path(thisYearPoints),
    lastYear: path(rows.map((r, i) => ({ x: xOf(i), y: yOf(r.runningLastYear) }))),
    twoYearsAgo: path(rows.map((r, i) => ({ x: xOf(i), y: yOf(r.runningTwoYearsAgo) }))),
    dot: thisYearPoints.length > 0 ? thisYearPoints[thisYearPoints.length - 1] : null,
    currentX: currentIndex >= 0 ? xOf(currentIndex) : null,
    ends: {
      lastYear: endOf((r) => r.runningLastYear),
      twoYearsAgo: endOf((r) => r.runningTwoYearsAgo),
    },
  }
}

export interface BarRect {
  x: number
  y: number
  width: number
  height: number
}

export interface MonthBarsGeometry {
  yMax: number
  /** The y of zero: the bottom of the box. */
  baseline: number
  bars: {
    index: number
    label: string
    lastYear: BarRect
    thisYear: BarRect | null
    gap: { x: number; y: number; text: string; under: boolean } | null
  }[]
}

export function monthBarsGeometry(rows: MonthRow[], box: Box): MonthBarsGeometry {
  let largest = 0
  for (const r of rows) largest = Math.max(largest, r.lastYear, r.thisYear ?? 0)
  const yMax = niceMax(largest)
  const plotHeight = Math.max(0, box.height - BAR_HEADROOM)
  const baseline = box.height
  const slot = rows.length > 0 ? box.width / rows.length : 0
  const barWidth = round1((slot * (1 - 2 * SLOT_PAD - SLOT_BETWEEN)) / 2)

  const rect = (x: number, value: number): BarRect => {
    const height = round1((Math.max(0, value) / yMax) * plotHeight)
    return {
      x: round1(x),
      y: round1(baseline - height),
      width: barWidth,
      height,
    }
  }

  return {
    yMax,
    baseline,
    bars: rows.map((r, i) => {
      const left = i * slot
      const lastYear = rect(left + slot * SLOT_PAD, r.lastYear)
      const thisYear =
        r.thisYear === null
          ? null
          : rect(left + slot * (SLOT_PAD + 0.5 * (1 - 2 * SLOT_PAD - SLOT_BETWEEN) + SLOT_BETWEEN), r.thisYear)
      const top = thisYear === null ? lastYear.y : Math.min(lastYear.y, thisYear.y)
      return {
        index: r.index,
        label: r.label,
        lastYear,
        thisYear,
        gap:
          r.gap === null
            ? null
            : {
                x: round1(left + slot / 2),
                y: round1(top - GAP_TEXT_OFFSET),
                text: gapLabel(r.gap),
                under: r.gap < 0,
              },
      }
    }),
  }
}
