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

  /** Right of a dot when the text fits there, otherwise left of it. */
  function sideOf(dotX: number, w: number): { dx: number; anchor: Anchor } {
    if (dotX + GAP + w <= width - EDGE) return { dx: GAP, anchor: "start" }
    return { dx: -GAP, anchor: "end" }
  }

  /** Add a label near its dot, moving it up or down until it clears the ones already placed. */
  function addNear(dot: { x: number; y: number }, dy: number, text: string, tone: ChartLabel["tone"], bold: boolean) {
    const { dx, anchor } = sideOf(dot.x, textWidth(text, bold))
    const x = fitX(dot.x + dx, text, bold, anchor)
    for (const step of [0, -14, 14, -28, 28, -42, 42]) {
      const y = dot.y + dy + step
      if (y < minBaseline || y > maxBaseline) continue
      if (placed.every((b) => !overlaps(boxOf(x, y, text, bold, anchor), b))) {
        add(x, y, text, anchor, tone, bold)
        return
      }
    }
    add(x, dot.y + dy, text, anchor, tone, bold)
  }

  const raisedText = money(Math.round(pace.raisedToDate))
  if (running) {
    const steadyText = `${money(Math.round(pace.steady))} at a steady pace`
    const wider = Math.max(textWidth(raisedText, true), textWidth(steadyText, false))
    const { dx, anchor } = sideOf(todayDot.x, wider)
    let raisedY = todayDot.y + 4
    let steadyY = steadyDot.y + 4
    const rBox = boxOf(todayDot.x + dx, raisedY, raisedText, true, anchor)
    const sBox = boxOf(steadyDot.x + dx, steadyY, steadyText, false, anchor)
    if (overlaps(rBox, sBox)) {
      if (pace.difference >= 0) {
        raisedY = todayDot.y - 8
        steadyY = steadyDot.y + 16
      } else {
        raisedY = todayDot.y + 18
        steadyY = steadyDot.y - 8
      }
    }
    add(todayDot.x + dx, raisedY, raisedText, anchor, "indigo", true)
    add(steadyDot.x + dx, steadyY, steadyText, anchor, "muted", false)
    if (forecast && forecastDot) {
      const text =
        forecast.kind === "date"
          ? `Goal around ${shortDate(forecast.date, today)}`
          : `About ${aboutMoney(forecast.amount)} by ${shortDate(endsOn, today)}`
      addNear(forecastDot, -9, text, "indigo", false)
    }
  } else if (finished) {
    addNear(todayDot, -9, raisedText, "indigo", true)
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
