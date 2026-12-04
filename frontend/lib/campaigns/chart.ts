/**
 * Geometry for the campaign chart: raised so far, steady pace, forecast, goal line,
 * direct labels and date ticks. Pure; the component only draws what this returns.
 * See "The chart" in `design-system/vantage/pages/campaigns.md`.
 */

import { longDate, money, shortDate } from "@/lib/donor-profile/format"
import { addDays, daysBetween } from "@/lib/home/week"

import { aboutMoney, runningTotals, type Pace } from "./pace"
import type { DayTotal, IsoDate } from "./types"

type Anchor = "start" | "middle" | "end"

export type ChartLabel = {
  x: number
  /** Text baseline. */
  y: number
  text: string
  anchor: Anchor
  tone: "ink" | "muted" | "indigo"
  bold: boolean
}

export type ChartTick = { x: number; text: string; anchor: Anchor; bold: boolean }

export type ChartModel = {
  width: number
  height: number
  viewBox: string
  goalY: number
  baseY: number
  todayX: number | null
  raisedPath: string
  steadyPath: string
  forecastPath: string | null
  dots: { x: number; y: number; kind: "today" | "steady" | "forecast" }[]
  labels: ChartLabel[]
  ticks: ChartTick[]
  summary: string
}

const SIZES = { wide: { width: 688, height: 240 }, narrow: { width: 340, height: 220 } } as const

const MARGIN_X = 12
const TOP = 34
const BOTTOM = 32
/** Space kept clear between a text box and the edge of the drawing. */
const EDGE = 2
/** Distance from a dot to its label. */
const GAP = 8
/** Where the tick texts sit under the axis (their baseline). */
export const TICK_BASELINE = 18
/** A middle date must be this far, as a share of the width, from every other date. */
const MIN_TICK_SPACING = 0.12

/** Estimated width of a text: 11px regular or 13px bold. */
export function textWidth(text: string, bold: boolean): number {
  return text.length * (bold ? 7.8 : 6.6)
}

type Box = { left: number; right: number; top: number; bottom: number }

function boxOf(x: number, y: number, text: string, bold: boolean, anchor: Anchor): Box {
  const w = textWidth(text, bold)
  const left = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2
  return { left, right: left + w, top: y - (bold ? 13 : 11), bottom: y + 3 }
}

function overlaps(a: Box, b: Box, gap = 2): boolean {
  return a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap
}

type Point = { x: number; y: number }
type Segment = { a: Point; b: Point }
type Spot = "right-below" | "right-above" | "right" | "left-below" | "left-above" | "left"

/** The square a dot takes up, for keeping labels off it. */
function dotBox(d: Point): Box {
  return { left: d.x - 5, right: d.x + 5, top: d.y - 5, bottom: d.y + 5 }
}

/** Whether a straight line passes through a box grown by `pad` (Liang-Barsky clipping). */
function crosses(s: Segment, b: Box, pad = 2): boolean {
  const dx = s.b.x - s.a.x
  const dy = s.b.y - s.a.y
  let t0 = 0
  let t1 = 1
  const edges: [number, number][] = [
    [-dx, s.a.x - (b.left - pad)],
    [dx, b.right + pad - s.a.x],
    [-dy, s.a.y - (b.top - pad)],
    [dy, b.bottom + pad - s.a.y],
  ]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false
      continue
    }
    const t = q / p
    if (p < 0) t0 = Math.max(t0, t)
    else t1 = Math.min(t1, t)
    if (t0 > t1) return false
  }
  return true
}

function r1(n: number): number {
  return Math.round(n * 10) / 10
}

function pathOf(points: { x: number; y: number }[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${r1(p.x)} ${r1(p.y)}`).join(" ")
}

export function buildChart(input: {
  name: string
  goal: number
  startsOn: IsoDate
  endsOn: IsoDate
  days: DayTotal[]
  today: IsoDate
  pace: Pace
  width: "wide" | "narrow"
}): ChartModel {
  const { name, goal, startsOn, endsOn, days, today, pace } = input
  const { width, height } = SIZES[input.width]
  const D = pace.windowDays
  const running = pace.phase === "running"
  const finished = pace.phase === "finished"

  const x0 = MARGIN_X
  const x1 = width - MARGIN_X
  const plotTop = TOP
  const baseY = height - BOTTOM
  const xOf = (i: number) => x0 + (Math.min(Math.max(i, 0), D) / D) * (x1 - x0)

  const cutoff = today < endsOn ? today : endsOn
  const totals = runningTotals(days, cutoff)
  const endIndex = finished ? D : running ? pace.elapsed : 0

  const highest = totals.reduce((m, t) => Math.max(m, t.total), 0)
  const forecast = running ? pace.forecast : null
  const yMax = Math.max(goal, highest, forecast?.kind === "amount" ? forecast.amount : 0, 1)
  const yOf = (v: number) => baseY - (Math.min(Math.max(v, 0), yMax) / yMax) * (baseY - plotTop)
  const goalY = yOf(goal)

  // Lines
  const raisedPoints = [{ x: xOf(0), y: yOf(0) }]
  for (const t of totals) {
    const index = Math.min(D, Math.max(1, daysBetween(startsOn, t.day) + 1))
    if (index > endIndex) continue
    raisedPoints.push({ x: xOf(index), y: yOf(t.total) })
  }
  const last = raisedPoints[raisedPoints.length - 1]
  if (endIndex > 0 && last.x < xOf(endIndex)) raisedPoints.push({ x: xOf(endIndex), y: yOf(pace.raisedToDate) })
  const raisedPath = pathOf(raisedPoints)
  const steadyPath = pathOf([
    { x: xOf(0), y: yOf(0) },
    { x: xOf(D), y: goalY },
  ])

  const todayDot = { x: xOf(endIndex), y: yOf(pace.raisedToDate) }
  const steadyDot = { x: xOf(endIndex), y: yOf(pace.steady) }
  let forecastPath: string | null = null
  let forecastDot: { x: number; y: number } | null = null
  if (forecast) {
    forecastDot =
      forecast.kind === "date"
        ? { x: xOf(daysBetween(startsOn, forecast.date) + 1), y: goalY }
        : { x: xOf(D), y: yOf(forecast.amount) }
    forecastPath = pathOf([todayDot, forecastDot])
  }

  const dots: ChartModel["dots"] = []
  if (running) {
    dots.push({ ...steadyDot, kind: "steady" })
    if (forecastDot) dots.push({ ...forecastDot, kind: "forecast" })
    dots.push({ ...todayDot, kind: "today" })
  }

  // Labels
  const placed: Box[] = []
  const labels: ChartLabel[] = []
  const minBaseline = 13 + EDGE
  const maxBaseline = height - 3 - EDGE

  function fitX(x: number, text: string, bold: boolean, anchor: Anchor): number {
    const w = textWidth(text, bold)
    if (anchor === "start") return Math.min(Math.max(x, EDGE), width - EDGE - w)
    if (anchor === "end") return Math.min(Math.max(x, EDGE + w), width - EDGE)
    return Math.min(Math.max(x, EDGE + w / 2), width - EDGE - w / 2)
  }

  function add(x: number, y: number, text: string, anchor: Anchor, tone: ChartLabel["tone"], bold: boolean) {
    const label: ChartLabel = {
      x: r1(fitX(x, text, bold, anchor)),
      y: r1(Math.min(Math.max(y, minBaseline), maxBaseline)),
      text,
      anchor,
      tone,
      bold,
    }
    labels.push(label)
    placed.push(boxOf(label.x, label.y, text, bold, anchor))
  }

  // Everything drawn that a label must not sit on.
  const segments: Segment[] = [{ a: { x: x0, y: goalY }, b: { x: x1, y: goalY } }]
  for (let i = 1; i < raisedPoints.length; i++) segments.push({ a: raisedPoints[i - 1], b: raisedPoints[i] })
  segments.push({ a: { x: xOf(0), y: yOf(0) }, b: { x: xOf(D), y: goalY } })
  if (forecastDot) segments.push({ a: todayDot, b: forecastDot })
  // The faint upright at today is left out: a label beside a dot never reaches it, and one moved
  // under or over its dot to fit (below) may sit across it, where the halo keeps it readable.

  /**
   * Add a label beside its dot at the first of `spots` that fits inside the plot
   * and touches no other label, dot or line. Every line here rises to the right,
   * so "below and right" and "above and left" are the spots a dot's own line
   * leaves free. If no spot is clear of the lines, the first that clears the
   * other labels is used (the text has a halo, so a line behind it stays readable).
   */
  function addBeside(
    dot: { x: number; y: number },
    text: string,
    tone: ChartLabel["tone"],
    bold: boolean,
    spots: Spot[]
  ) {
    const h = bold ? 13 : 11
    // Each spot beside the dot first, then the same spots a line or more further away.
    const candidates = [0, 14, 28, 42].flatMap((away) =>
      spots
        .filter((spot) => away === 0 || spot.includes("-"))
        .map((spot) => {
          const anchor: Anchor = spot.startsWith("right") ? "start" : "end"
          let x = dot.x + (anchor === "start" ? GAP : -GAP)
          const y = spot.endsWith("below")
            ? dot.y + h + 5 + away
            : spot.endsWith("above")
              ? dot.y - 9 - away
              : dot.y + 4
          // No room on that side: once a line clear of the dot, slide the text over or under it to fit.
          if (away > 0) x = fitX(x, text, bold, anchor)
          return { x, y, anchor, box: boxOf(x, y, text, bold, anchor) }
        })
    )
    const inside = candidates.filter(
      (c) => c.box.left >= EDGE && c.box.right <= width - EDGE && c.box.top >= EDGE && c.box.bottom <= baseY - 2
    )
    const free = inside.filter(
      (c) =>
        placed.every((b) => !overlaps(c.box, b)) &&
        dots.every((d) => (d.x === dot.x && d.y === dot.y) || !overlaps(c.box, dotBox(d)))
    )
    const best = free.find((c) => segments.every((s) => !crosses(s, c.box))) ?? free[0] ?? inside[0]
    if (best) {
      add(best.x, best.y, text, best.anchor, tone, bold)
      return
    }
    // No room beside the dot at all (a very short text box): clamp the first spot into the drawing.
    const first = candidates[0]
    add(dot.x + (first.anchor === "start" ? GAP : -GAP), first.y, text, first.anchor, tone, bold)
  }

  const raisedText = money(Math.round(pace.raisedToDate))
  if (running) {
    const steadyText = `${money(Math.round(pace.steady))} at a steady pace`
    const ahead = pace.difference >= 0
    // The upper of the two dots takes the space above it, the lower the space below.
    addBeside(
      todayDot,
      raisedText,
      "indigo",
      true,
      ahead
        ? ["left-above", "right-below", "right-above", "left-below", "right", "left"]
        : ["right-below", "left-below", "left-above", "right-above", "right", "left"]
    )
    addBeside(
      steadyDot,
      steadyText,
      "muted",
      false,
      ahead
        ? ["right-below", "left-below", "left-above", "right-above", "right", "left"]
        : ["left-above", "right-above", "right-below", "left-below", "right", "left"]
    )
    if (forecast && forecastDot) {
      const text =
        forecast.kind === "date"
          ? `Goal around ${shortDate(forecast.date, today)}`
          : `About ${aboutMoney(forecast.amount)} by ${shortDate(endsOn, today)}`
      addBeside(forecastDot, text, "indigo", false, ["right-above", "left-above", "left-below", "right-below", "left", "right"])
    }
  } else if (finished) {
    addBeside(todayDot, raisedText, "indigo", true, ["left-above", "left-below", "left", "right-above", "right-below"])
  }
  const goalText = `${money(goal)} goal`
  const goalBox = boxOf(x0, goalY - 6, goalText, false, "start")
  let goalLabelY = goalY - 6
  for (const step of [0, -14, 14, -28, 28]) {
    const y = goalY - 6 + step
    if (y < minBaseline || y > maxBaseline) continue
    if (placed.every((b) => !overlaps({ ...goalBox, top: y - 11, bottom: y + 3 }, b))) {
      goalLabelY = y
      break
    }
  }
  add(x0, goalLabelY, goalText, "start", "muted", false)

  // Ticks
  const tickBoxes: Box[] = []
  const ticks: ChartTick[] = []
  const tickBox = (t: ChartTick) => boxOf(t.x, 0, t.text, t.bold, t.anchor)
  const startTick: ChartTick = { x: x0, text: shortDate(startsOn, today), anchor: "start", bold: false }
  const endTick: ChartTick = { x: x1, text: shortDate(endsOn, today), anchor: "end", bold: false }
  tickBoxes.push(tickBox(startTick), tickBox(endTick))
  ticks.push(startTick, endTick)
  const tickXs = [startTick.x, endTick.x]

  if (running) {
    const text = `Today, ${shortDate(today, today)}`
    const tick: ChartTick = { x: todayDot.x, text, anchor: "middle", bold: true }
    const box = tickBox(tick)
    const clear = box.left >= EDGE && box.right <= width - EDGE && tickBoxes.every((b) => !overlaps(box, b, 6))
    ticks.push(clear ? tick : { ...tick, text: "" })
    tickXs.push(tick.x)
  }

  if (input.width === "wide") {
    for (const third of [1, 2]) {
      const k = Math.round((D * third) / 3)
      if (k < 1 || k >= D) continue
      const x = xOf(k)
      const tick: ChartTick = { x, text: shortDate(addDays(startsOn, k - 1), today), anchor: "middle", bold: false }
      const box = tickBox(tick)
      const spaced = tickXs.every((tx) => Math.abs(tx - x) >= MIN_TICK_SPACING * width)
      if (spaced && box.left >= EDGE && box.right <= width - EDGE) {
        ticks.push(tick)
        tickXs.push(x)
      }
    }
  }
  ticks.sort((a, b) => a.x - b.x)

  // Summary
  const goalWords = money(goal)
  let summary: string
  if (finished) {
    summary = `${name}, ${longDate(startsOn, today)} to ${longDate(endsOn, today)}. Raised ${raisedText} against a ${goalWords} goal.`
  } else if (running) {
    summary =
      `${name} since ${longDate(startsOn, today)}. Raised ${raisedText} by ${longDate(today, today)}, ` +
      `against ${money(Math.round(pace.steady))} at a steady pace toward the ${goalWords} goal.`
    if (forecast?.kind === "date") summary += ` At this rate the goal is reached around ${longDate(forecast.date, today)}.`
    else if (forecast?.kind === "amount") {
      summary += ` At this rate you would reach about ${aboutMoney(forecast.amount)} by ${longDate(endsOn, today)}.`
    }
  } else {
    summary = `${name} starts on ${longDate(startsOn, today)}, with a ${goalWords} goal.`
  }

  return {
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    goalY: r1(goalY),
    baseY,
    todayX: running ? r1(todayDot.x) : null,
    raisedPath,
    steadyPath,
    forecastPath,
    dots: dots.map((d) => ({ x: r1(d.x), y: r1(d.y), kind: d.kind })),
    labels,
    ticks,
    summary,
  }
}
