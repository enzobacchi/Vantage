"use client"

import * as React from "react"

import { keyNumberRows, keyNumbersSubheading, monthlyGiversCaption } from "@/lib/giving/trends"
import type { MonthlyGivers, Pair, TrendsPacing, TrendsPeriod } from "@/lib/giving/types"

interface KeyNumbersProps {
  trends: TrendsPacing
  period: TrendsPeriod
  /** Null when this part is missing or failed: its row is left out. */
  newDonors: Pair | null
  monthlyGivers: MonthlyGivers | null
}

const TH = "py-2 text-right text-sm font-semibold text-ink-2"

export function KeyNumbers({ trends, period, newDonors, monthlyGivers }: KeyNumbersProps) {
  const headingId = React.useId()
  const rows = keyNumberRows({ pacing: trends.pacing, newDonors, monthlyGivers })
  const heads = period.current
    ? { now: "This year", before: "Last year" }
    : { now: period.labels.thisYear, before: period.labels.lastYear }
  return (
    <section
      aria-labelledby={headingId}
      data-testid="trends-key-numbers"
      className="flex min-w-0 flex-col gap-3 rounded-[20px] border border-border p-6 md:p-7"
    >
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="m-0 text-lg leading-[26px] font-bold">
          Key numbers
        </h2>
        <p className="m-0 text-ink-2">{keyNumbersSubheading(period)}</p>
      </div>
      <div className="relative overflow-x-auto">
        <table className="w-full border-collapse tabular-nums">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="py-2 text-left text-sm font-semibold text-ink-2">
                Measure
              </th>
              <th scope="col" className={TH}>
                {heads.now}
              </th>
              <th scope="col" className={`${TH} pl-3`}>
                {heads.before}
              </th>
              <th scope="col" className={`${TH} pl-3`}>
                Change
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-b border-border last:border-b-0">
                <th scope="row" className="py-3 pr-3 text-left font-normal">
                  {row.label}
                </th>
                <td className="py-3 text-right font-semibold">{row.value}</td>
                <td className="py-3 pl-3 text-right text-ink-2">{row.previous}</td>
                <td className="py-3 pl-3 text-right whitespace-nowrap text-ink-2">{row.change}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {monthlyGivers !== null && <p className="m-0 text-sm text-ink-2">{monthlyGiversCaption(monthlyGivers.months)}</p>}
    </section>
  )
}
