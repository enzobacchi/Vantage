"use client"

import * as React from "react"

import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { monthBarsGeometry } from "@/lib/giving/chart-geometry"
import { wholeMoney } from "@/lib/giving/format"
import { currentMonthNote, monthBarsSummary, monthNameAt, monthRows } from "@/lib/giving/trends"
import type { TrendsPacing, TrendsPeriod } from "@/lib/giving/types"

// Drawn on a fixed canvas that scales with its box; below 720px of room the box scrolls.
const WIDTH = 760
const HEIGHT = 300
const MARGIN = { top: 8, right: 4, bottom: 32, left: 4 }
const PLOT_W = WIDTH - MARGIN.left - MARGIN.right
const PLOT_H = HEIGHT - MARGIN.top - MARGIN.bottom

interface MonthBarsChartProps {
  trends: TrendsPacing
  period: TrendsPeriod
  startMonth: number
}

/** "+$4,000", "−$9,000" with a true minus; "level" when equal. */
function exactGap(gap: number): string {
  const r = Math.round(gap)
  if (r === 0) return "level"
  return r > 0 ? `+${wholeMoney(r)}` : wholeMoney(r)
}

export function MonthBarsChart({ trends, period, startMonth }: MonthBarsChartProps) {
  const headingId = React.useId()
  const tableId = React.useId()
  const [open, setOpen] = React.useState(false)

  const rows = monthRows(trends.pacing, period)
  const geo = monthBarsGeometry(rows, { width: PLOT_W, height: PLOT_H })
  const note = currentMonthNote(rows, period, startMonth)
  const slot = rows.length > 0 ? PLOT_W / rows.length : 0
  const heads = period.current ? ["This year", "Last year"] : [period.labels.thisYear, period.labels.lastYear]

  return (
    <section
      aria-labelledby={headingId}
      data-testid="trends-month-bars"
      className="flex min-w-0 flex-col gap-4 rounded-[20px] border border-border p-6 md:p-7"
    >
      <h2 id={headingId} className="m-0 text-lg leading-[26px] font-bold">
        Month by month
      </h2>
      <ul className="m-0 flex list-none flex-wrap gap-x-6 gap-y-2 p-0">
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-block size-3.5 rounded-[3px] bg-indigo" />
          <span className="text-ink-2">{heads[0]}</span>
        </li>
        <li className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="inline-block size-3.5 rounded-[3px] border-[1.5px] border-ink-3 bg-background"
          />
          <span className="text-ink-2">{heads[1]}</span>
        </li>
        <li className="text-ink-2">Numbers show the gap</li>
      </ul>
      <div className="relative overflow-x-auto">
        <svg
          role="img"
          aria-label={monthBarsSummary(rows, period, startMonth)}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="block h-auto w-full min-w-[720px]"
        >
          <g transform={`translate(${MARGIN.left} ${MARGIN.top})`}>
            {geo.bars.map((bar) => {
              const row = rows[bar.index]
              return (
                <g key={bar.index}>
                  <rect
                    x={bar.lastYear.x}
                    y={bar.lastYear.y}
                    width={bar.lastYear.width}
                    height={bar.lastYear.height}
                    fill="var(--bg)"
                    stroke="var(--ink-3)"
                    strokeWidth={1.5}
                  />
                  {bar.thisYear && (
                    <rect
                      x={bar.thisYear.x}
                      y={bar.thisYear.y}
                      width={bar.thisYear.width}
                      height={bar.thisYear.height}
                      fill="var(--indigo)"
                    />
                  )}
                  {bar.gap && (
                    <text x={bar.gap.x} y={bar.gap.y} textAnchor="middle" fontSize={13} fill="var(--ink-2)" className="tabular-nums">
                      {bar.gap.text}
                    </text>
                  )}
                  <text
                    x={(bar.index + 0.5) * slot}
                    y={geo.baseline + 22}
                    textAnchor="middle"
                    fontSize={13}
                    fill={row.current ? "var(--ink)" : "var(--ink-2)"}
                    fontWeight={row.current ? 700 : 400}
                  >
                    {bar.label}
                  </text>
                </g>
              )
            })}
            <line x1={0} x2={PLOT_W} y1={geo.baseline} y2={geo.baseline} stroke="var(--border-strong)" strokeWidth={1} />
          </g>
        </svg>
      </div>
      {note !== null && <p className="m-0 text-ink-2">{note}</p>}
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
            <table className="w-full min-w-[420px] border-collapse tabular-nums">
              <caption className="sr-only">Each month, this year against last year</caption>
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className="py-2 text-left text-sm font-semibold text-ink-2">
                    Month
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right text-sm font-semibold text-ink-2">
                    {heads[0]}
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right text-sm font-semibold text-ink-2">
                    {heads[1]}
                  </th>
                  <th scope="col" className="py-2 pl-3 text-right text-sm font-semibold text-ink-2">
                    Gap
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.index} className="border-b border-border last:border-b-0">
                    <th scope="row" className="py-2 pr-3 text-left font-normal">
                      {monthNameAt(row.index, startMonth)}
                    </th>
                    <td className="py-2 pl-3 text-right font-semibold">
                      {row.thisYear === null ? "—" : wholeMoney(row.thisYear)}
                    </td>
                    <td className="py-2 pl-3 text-right text-ink-2">{wholeMoney(row.lastYear)}</td>
                    <td className="py-2 pl-3 text-right text-ink-2">{row.gap === null ? "—" : exactGap(row.gap)}</td>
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
