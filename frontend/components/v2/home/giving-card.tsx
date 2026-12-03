"use client"

import { TrendingDown, TrendingUp } from "lucide-react"
import { Line, LineChart, ResponsiveContainer, XAxis, YAxis } from "recharts"

import { formatMoney } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import type { GivingPacing } from "@/lib/pacing/service"

interface GivingCardProps {
  /** `null` means the feature loaded but failed. */
  giving: GivingPacing | null
  onRetry: () => void
}

const CARD = "flex flex-col gap-[18px] rounded-[20px] border border-border p-6"
const TITLE = "m-0 text-lg leading-[26px] font-bold"

interface DotProps {
  cx?: number
  cy?: number
  index?: number
}

function Comparison({ changePct }: { changePct: number | null }) {
  if (changePct === null) {
    return <p className="m-0 text-ink-2">Nothing at this date last year to compare with.</p>
  }
  const p = Math.round(Math.abs(changePct))
  if (changePct >= 0) {
    return (
      <p className="m-0 flex items-center gap-2 font-semibold text-green">
        <TrendingUp aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={1.75} />
        {p}% ahead of this date last year
      </p>
    )
  }
  return (
    <p className="m-0 flex items-center gap-2 font-semibold text-ink-2">
      <TrendingDown aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={1.75} />
      {p}% behind this date last year
    </p>
  )
}

export function GivingCard({ giving, onRetry }: GivingCardProps) {
  if (giving === null) {
    return (
      <section data-testid="giving-this-year" className={CARD}>
        <h2 className={TITLE}>Giving this year</h2>
        <SectionError onRetry={onRetry} />
      </section>
    )
  }

  const [twoAgo, last] = giving.years
  const { metrics, months, currentMonthIndex } = giving
  const raised = metrics.raised.value
  const data = months.map((m) => ({
    month: m.label,
    twoAgo: m.cumulative[0],
    last: m.cumulative[1],
    current: m.cumulative[2],
  }))
  const ticks = [0, 3, 6, 9, 11].map((i) => months[i]?.label).filter((l): l is string => Boolean(l))

  const atMonth = months[currentMonthIndex]
  const label =
    `Running total of giving by month. This year reached ${formatMoney(raised)}, ` +
    `against ${formatMoney(metrics.raised.previous)} at the same date last year` +
    (atMonth ? ` and ${formatMoney(atMonth.cumulative[0])} by the end of ${atMonth.label} the year before.` : ".")

  return (
    <section data-testid="giving-this-year" className={CARD}>
      <div className="flex flex-col gap-0.5">
        <h2 className={TITLE}>Giving this year</h2>
        <div
          data-testid="giving-total"
          className="text-4xl leading-[44px] font-bold tracking-[-0.03em] tabular-nums"
        >
          {formatMoney(raised)}
        </div>
        <Comparison changePct={metrics.raised.changePct} />
      </div>

      <div role="img" aria-label={label} className="h-[150px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <YAxis hide domain={[0, "dataMax"]} />
            <XAxis
              dataKey="month"
              ticks={ticks}
              interval={0}
              tickLine={false}
              axisLine={{ stroke: "var(--border)", strokeWidth: 1 }}
              tick={{ fontSize: 14, fill: "var(--ink-3)" }}
              tickMargin={8}
              padding={{ left: 8, right: 8 }}
            />
            <Line
              dataKey="twoAgo"
              type="monotone"
              stroke="var(--ink-3)"
              strokeWidth={1.5}
              strokeDasharray="3 4"
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
            <Line
              dataKey="last"
              type="monotone"
              stroke="var(--ink-3)"
              strokeWidth={1.5}
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
            <Line
              dataKey="current"
              type="monotone"
              stroke="var(--indigo)"
              strokeWidth={3}
              connectNulls={false}
              activeDot={false}
              isAnimationActive={false}
              dot={({ cx, cy, index }: DotProps) =>
                index === currentMonthIndex && cx != null && cy != null ? (
                  <circle
                    key="current-dot"
                    cx={cx}
                    cy={cy}
                    r={5}
                    fill="var(--indigo)"
                    stroke="var(--background)"
                    strokeWidth={2}
                  />
                ) : (
                  <g key={`dot-${index}`} />
                )
              }
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="flex flex-wrap gap-x-[18px] gap-y-1.5 text-sm leading-5 text-ink-2">
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="h-[3px] w-[18px] rounded-sm bg-indigo" />
          This year
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="h-0.5 w-[18px]" style={{ background: "var(--ink-3)" }} />
          {last.label}
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="h-0 w-[18px]" style={{ borderTop: "2px dashed var(--ink-3)" }} />
          {twoAgo.label}
        </span>
      </div>

      <dl className="m-0 flex flex-col">
        <Stat label="Donors who gave" value={metrics.donors.value.toLocaleString("en-US")} />
        <Stat label="Average gift" value={formatMoney(metrics.averageGift.value)} />
        <Stat label="Gifts per donor" value={metrics.giftsPerDonor.value.toFixed(1)} last />
      </dl>
    </section>
  )
}

function Stat({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 border-t border-border py-3 ${last ? "pb-0" : ""}`}>
      <dt className="text-ink-2">{label}</dt>
      <dd className="m-0 font-semibold tabular-nums">{value}</dd>
    </div>
  )
}
