"use client"

import * as React from "react"

import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { ChartTip } from "@/components/v2/giving/chart-tip"
import { nearestMonth, runningTotalGeometry } from "@/lib/giving/chart-geometry"
import { giftDate, wholeMoney } from "@/lib/giving/format"
import {
  chartSummary,
  endLabels,
  legendEntries,
  monthNameAt,
  monthRows,
  runningTip,
  type LegendEntry,
} from "@/lib/giving/trends"
import type { IsoDate, TrendsPacing, TrendsPeriod } from "@/lib/giving/types"

// The SVG is drawn at the width of its box, so text stays 14px and the end labels always fit;
// below MIN_WIDTH of room the box scrolls. WIDTH is only used until the box has been measured.
const WIDTH = 880
const MIN_WIDTH = 560
const HEIGHT = 372
const MARGIN = { top: 28, right: 124, bottom: 36, left: 60 }
const PLOT_H = HEIGHT - MARGIN.top - MARGIN.bottom

/** The content width of an element, followed as it resizes; null until first measured. */
function useBoxWidth(ref: React.RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = React.useState<number | null>(null)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return width
}
/** Smallest distance between two labels at the right end of the lines (text is 14px). */
const LABEL_GAP = 17

interface RunningTotalChartProps {
  trends: TrendsPacing
  period: TrendsPeriod
  startMonth: number
  today: IsoDate
}

function Sample({ kind }: { kind: LegendEntry["key"] }) {
  return (
    <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true" className="shrink-0">
      <line
        x1="1"
        x2="27"
        y1="5"
        y2="5"
        stroke={kind === "thisYear" ? "var(--indigo)" : "var(--ink-3)"}
        strokeWidth={kind === "thisYear" ? 3 : 1.5}
        strokeDasharray={kind === "twoYearsAgo" ? "5 4" : undefined}
        strokeLinecap="butt"
      />
    </svg>
  )
}

/** Pushes labels apart so two never overlap; keeps their order. */
function spread<T extends { y: number }>(items: T[]): T[] {
  const sorted = [...items].sort((a, b) => a.y - b.y)
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].y - sorted[i - 1].y < LABEL_GAP) sorted[i] = { ...sorted[i], y: sorted[i - 1].y + LABEL_GAP }
  }
  return sorted
}

export function RunningTotalChart({ trends, period, startMonth, today }: RunningTotalChartProps) {
  const headingId = React.useId()
  const tableId = React.useId()
  const [open, setOpen] = React.useState(false)
  const boxRef = React.useRef<HTMLDivElement>(null)
  const boxWidth = useBoxWidth(boxRef)
  const width = Math.max(MIN_WIDTH, boxWidth ?? WIDTH)
  const plotW = width - MARGIN.left - MARGIN.right

  const svgRef = React.useRef<SVGSVGElement>(null)
  const [active, setActive] = React.useState<number | null>(null)

  const rows = monthRows(trends.pacing, period)
  const geo = runningTotalGeometry(rows, { width: plotW, height: PLOT_H })
  const legend = legendEntries(trends, period)
  const ends = endLabels(trends, period)

  const labelPoints = spread(
    ends.flatMap((end) => {
      const point = end.key === "thisYear" ? geo.dot : geo.ends[end.key]
      return point ? [{ key: end.key, text: end.text, y: point.y }] : []
    })
  )

  const heads = [
    period.current ? "This year" : period.labels.thisYear,
    period.labels.lastYear,
    period.labels.twoYearsAgo,
  ]
  const dotFigure = period.current && geo.dot ? legend[0].figure : null
  const dotNearEdge = geo.dot !== null && geo.dot.x > plotW - 110
  const markerNearEdge = geo.currentX !== null && geo.currentX > plotW - 100

  const shown = active !== null && active < rows.length ? active : null
  const tip = shown === null ? null : runningTip(rows[shown], period, startMonth)
  const tipPct = shown === null ? 0 : ((MARGIN.left + geo.monthX[shown]) / width) * 100
  const tipSentence = tip === null ? "" : `${tip.title}. ${tip.lines.map((l) => `${l.label} ${l.value}`).join(". ")}.`

  function pointAt(clientX: number) {
    const box = svgRef.current?.getBoundingClientRect()
    if (!box || box.width === 0) return
    setActive(nearestMonth((clientX - box.left) * (width / box.width) - MARGIN.left, geo.monthX))
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const last = rows.length - 1
    if (last < 0) return
    const start = rows.findIndex((r) => r.current)
    const from = shown ?? (start >= 0 ? start : last)
    let next: number | null = null
    if (e.key === "ArrowRight") next = shown === null ? from : Math.min(last, from + 1)
    else if (e.key === "ArrowLeft") next = shown === null ? from : Math.max(0, from - 1)
    else if (e.key === "Home") next = 0
    else if (e.key === "End") next = last
    else if (e.key === "Escape") {
      setActive(null)
      return
    } else return
    e.preventDefault()
    setActive(next)
  }

  return (
    <section
      aria-labelledby={headingId}
      data-testid="trends-running-total"
      className="flex min-w-0 flex-col gap-4 rounded-[20px] border border-border p-6 md:p-7"
    >
      <h2 id={headingId} className="m-0 text-lg leading-[26px] font-bold">
        Running total by month
      </h2>
      <ul className="m-0 flex list-none flex-wrap gap-x-6 gap-y-2 p-0">
        {legend.map((entry) => (
          <li key={entry.key} className="flex items-center gap-2">
            <Sample kind={entry.key} />
            <span className="text-ink-2">{entry.label}</span>
            <span className="font-semibold tabular-nums">{entry.figure}</span>
          </li>
        ))}
      </ul>
      <div ref={boxRef} className="overflow-x-auto">
        <div
          role="group"
          tabIndex={0}
          aria-label="Running total by month. Use the left and right arrow keys to read each month."
          onKeyDown={onKeyDown}
          onBlur={() => setActive(null)}
          className="relative rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
          style={{ minWidth: MIN_WIDTH }}
        >
          <svg
            ref={svgRef}
            role="img"
            aria-label={chartSummary(trends, period)}
            viewBox={`0 0 ${width} ${HEIGHT}`}
            className="block h-auto w-full"
            style={{ minWidth: MIN_WIDTH }}
          >
            <g transform={`translate(${MARGIN.left} ${MARGIN.top})`}>
              {geo.ticks.map((tick) => (
                <g key={tick.value}>
                  <line x1={0} x2={plotW} y1={tick.y} y2={tick.y} stroke="var(--border)" strokeWidth={1} />
                  <text
                    x={-10}
                    y={tick.y + 5}
                    textAnchor="end"
                    fontSize={14}
                    fill="var(--ink-2)"
                    className="tabular-nums"
                  >
                    {tick.label}
                  </text>
                </g>
              ))}
              {geo.currentX !== null && (
                <g>
                  <line
                    x1={geo.currentX}
                    x2={geo.currentX}
                    y1={-6}
                    y2={PLOT_H}
                    stroke="var(--ink-3)"
                    strokeWidth={1.5}
                    strokeDasharray="2 4"
                  />
                  <text
                    x={geo.currentX}
                    y={-12}
                    textAnchor={markerNearEdge ? "end" : "middle"}
                    fontSize={14}
                    fill="var(--ink-2)"
                  >
                    {`Today, ${giftDate(today, today)}`}
                  </text>
                </g>
              )}
              <path d={geo.twoYearsAgo} fill="none" stroke="var(--ink-3)" strokeWidth={1.5} strokeDasharray="6 5" />
              <path d={geo.lastYear} fill="none" stroke="var(--ink-3)" strokeWidth={1.5} />
              {geo.thisYear !== "" && (
                <path
                  d={geo.thisYear}
                  fill="none"
                  stroke="var(--indigo)"
                  strokeWidth={3}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}
              {geo.dot && <circle cx={geo.dot.x} cy={geo.dot.y} r={5.5} fill="var(--indigo)" />}
              {dotFigure !== null && geo.dot && (
                <text
                  x={dotNearEdge ? geo.dot.x - 10 : geo.dot.x + 12}
                  y={dotNearEdge ? geo.dot.y - 12 : geo.dot.y - 8}
                  textAnchor={dotNearEdge ? "end" : "start"}
                  fontSize={14}
                  fontWeight={700}
                  fill="var(--ink)"
                  className="tabular-nums"
                >
                  {dotFigure}
                </text>
              )}
              {labelPoints.map((label) => (
                <text
                  key={label.key}
                  x={plotW + 10}
                  y={label.y + 5}
                  fontSize={14}
                  fill={label.key === "thisYear" ? "var(--ink)" : "var(--ink-2)"}
                  fontWeight={label.key === "thisYear" ? 700 : 400}
                >
                  {label.text}
                </text>
              ))}
              {shown !== null && (
                <g pointerEvents="none">
                  <line
                    x1={geo.monthX[shown]}
                    x2={geo.monthX[shown]}
                    y1={0}
                    y2={PLOT_H}
                    stroke="var(--ink-3)"
                    strokeWidth={1}
                  />
                  {geo.points[shown].twoYearsAgo && (
                    <circle
                      cx={geo.points[shown].twoYearsAgo.x}
                      cy={geo.points[shown].twoYearsAgo.y}
                      r={4}
                      fill="var(--ink-3)"
                    />
                  )}
                  <circle
                    cx={geo.points[shown].lastYear.x}
                    cy={geo.points[shown].lastYear.y}
                    r={4}
                    fill="var(--ink-3)"
                  />
                  {geo.points[shown].thisYear && (
                    <circle
                      cx={geo.points[shown].thisYear.x}
                      cy={geo.points[shown].thisYear.y}
                      r={4}
                      fill="var(--indigo)"
                    />
                  )}
                </g>
              )}
              <rect
                x={0}
                y={0}
                width={plotW}
                height={PLOT_H}
                fill="transparent"
                style={{ pointerEvents: "all" }}
                onPointerMove={(e) => pointAt(e.clientX)}
                onPointerDown={(e) => pointAt(e.clientX)}
                onPointerLeave={() => setActive(null)}
              />
              {rows.map((row, i) => (
                <text
                  key={row.index}
                  x={geo.monthX[i]}
                  y={PLOT_H + 24}
                  textAnchor="middle"
                  fontSize={14}
                  fill={row.current ? "var(--ink)" : "var(--ink-2)"}
                  fontWeight={row.current ? 700 : 400}
                >
                  {row.label}
                </text>
              ))}
            </g>
          </svg>
          {tip && <ChartTip content={tip} leftPct={tipPct} topPx={MARGIN.top} flip={tipPct > 60} />}
          <span aria-live="polite" className="sr-only">
            {tipSentence}
          </span>
        </div>
      </div>
      <div className="flex flex-col items-start gap-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={tableId}
          onClick={() => setOpen((v) => !v)}
          className={`${BTN_TEXT} -ml-2`}
        >
          See the numbers
        </button>
        {open && (
          <div id={tableId} className="relative w-full overflow-x-auto">
            <table className="w-full min-w-[480px] border-collapse tabular-nums">
              <caption className="sr-only">Running total at the end of each month</caption>
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className="py-2 text-left text-sm font-semibold text-ink-2">
                    Month
                  </th>
                  {heads.map((head) => (
                    <th key={head} scope="col" className="py-2 pl-3 text-right text-sm font-semibold text-ink-2">
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.index} className="border-b border-border last:border-b-0">
                    <th scope="row" className="py-2 pr-3 text-left font-normal">
                      {monthNameAt(row.index, startMonth)}
                    </th>
                    <td className="py-2 pl-3 text-right font-semibold">
                      {row.runningThisYear === null ? "—" : wholeMoney(row.runningThisYear)}
                    </td>
                    <td className="py-2 pl-3 text-right text-ink-2">{wholeMoney(row.runningLastYear)}</td>
                    <td className="py-2 pl-3 text-right text-ink-2">{wholeMoney(row.runningTwoYearsAgo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
