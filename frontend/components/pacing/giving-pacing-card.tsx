"use client"

import * as React from "react"
import { ArrowDownRight, ArrowUpRight, Minus, TrendingUp } from "lucide-react"
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"

import { getGivingPacing, type GivingPacingResult } from "@/app/actions/pacing"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { formatCurrency } from "@/lib/format"
import type { MetricComparison } from "@/lib/pacing/pacing"
import type { GivingPacing } from "@/lib/pacing/service"

// Series colours, checked for colour-blind separation and contrast on both
// surfaces. The colour belongs to the year's role (this / last / two ago);
// the light and dark values live in app/globals.css.
const COLORS = {
  current: "var(--pacing-current)",
  last: "var(--pacing-last)",
  twoAgo: "var(--pacing-two-ago)",
} as const

const compactCurrency = (value: number) =>
  new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value)

const wholeCurrency = (value: number) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value)

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })

function Change({ metric }: { metric: MetricComparison }) {
  if (metric.changePct === null) {
    return <p className="text-xs text-muted-foreground">Nothing to compare with last year</p>
  }
  const pct = metric.changePct
  const Icon = pct > 0 ? ArrowUpRight : pct < 0 ? ArrowDownRight : Minus
  const tone =
    pct > 0
      ? "text-success-600 dark:text-success-400"
      : pct < 0
        ? "text-danger-600 dark:text-danger-400"
        : "text-muted-foreground"
  const text = pct === 0 ? "Same as last year" : `${pct > 0 ? "Up" : "Down"} ${Math.abs(pct)}% on last year`
  return (
    <p className="flex items-center gap-1 text-xs text-muted-foreground">
      <Icon className={`size-3.5 shrink-0 ${tone}`} aria-hidden />
      {text}
    </p>
  )
}

function Metric({ label, value, metric }: { label: string; value: string; metric: MetricComparison }) {
  return (
    <div className="min-w-0 rounded-lg border bg-background/50 p-3" data-metric={label}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 truncate text-xl font-semibold tabular-nums">{value}</p>
      <div className="mt-1">
        <Change metric={metric} />
      </div>
    </div>
  )
}

function Charts({ pacing }: { pacing: GivingPacing }) {
  const [twoAgo, last, current] = pacing.years

  const config = {
    current: { label: current.label, color: COLORS.current },
    last: { label: last.label, color: COLORS.last },
    twoAgo: { label: twoAgo.label, color: COLORS.twoAgo },
  } satisfies ChartConfig

  const cumulative = pacing.months.map((m) => ({
    month: m.label,
    twoAgo: m.cumulative[0],
    last: m.cumulative[1],
    current: m.cumulative[2],
  }))
  const monthly = pacing.months.map((m) => ({ month: m.label, last: m.monthly[1], current: m.monthly[2] }))

  const axis = { tickLine: false, axisLine: false, tickMargin: 8, fontSize: 12 } as const
  const tooltipRow = (value: unknown, name: unknown) => (
    <div className="flex w-full items-center justify-between gap-4">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <span className="size-2 rounded-[2px]" style={{ background: `var(--color-${String(name)})` }} />
        {config[name as keyof typeof config]?.label ?? String(name)}
      </span>
      <span className="font-medium tabular-nums">{wholeCurrency(Number(value))}</span>
    </div>
  )

  return (
    <div className="grid gap-6 @4xl/main:grid-cols-2">
      <figure className="min-w-0">
        <figcaption className="mb-2 text-sm font-medium">
          Running total
          <span className="ml-2 font-normal text-muted-foreground">each year added up month by month</span>
        </figcaption>
        <ChartContainer config={config} className="aspect-auto h-[260px] w-full">
          <LineChart accessibilityLayer data={cumulative} margin={{ left: 4, right: 12, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="month" {...axis} />
            <YAxis {...axis} width={56} tickFormatter={compactCurrency} />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  indicator="line"
                  formatter={tooltipRow}
                />
              }
            />
            <ChartLegend content={<ChartLegendContent />} />
            <Line dataKey="twoAgo" type="monotone" stroke="var(--color-twoAgo)" strokeWidth={2} dot={false} />
            <Line dataKey="last" type="monotone" stroke="var(--color-last)" strokeWidth={2} dot={false} />
            <Line
              dataKey="current"
              type="monotone"
              stroke="var(--color-current)"
              strokeWidth={3}
              dot={false}
              activeDot={{ r: 5 }}
              connectNulls={false}
            />
          </LineChart>
        </ChartContainer>
      </figure>

      <figure className="min-w-0">
        <figcaption className="mb-2 text-sm font-medium">
          Month by month
          <span className="ml-2 font-normal text-muted-foreground">
            this year against last year · {pacing.months[pacing.currentMonthIndex].label} is the month so far
          </span>
        </figcaption>
        <ChartContainer config={config} className="aspect-auto h-[260px] w-full">
          <BarChart accessibilityLayer data={monthly} margin={{ left: 4, right: 12, top: 8 }} barGap={2}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="month" {...axis} />
            <YAxis {...axis} width={56} tickFormatter={compactCurrency} />
            <ChartTooltip
              cursor={{ fill: "var(--muted)", opacity: 0.5 }}
              content={
                <ChartTooltipContent
                  formatter={tooltipRow}
                />
              }
            />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar dataKey="last" fill="var(--color-last)" radius={[4, 4, 0, 0]} maxBarSize={18} />
            <Bar dataKey="current" fill="var(--color-current)" radius={[4, 4, 0, 0]} maxBarSize={18} />
          </BarChart>
        </ChartContainer>
      </figure>

      {/* The same numbers as a table, for screen readers. */}
      <table className="sr-only">
        <caption>Giving by month for {twoAgo.label}, {last.label} and {current.label}</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            {pacing.years.map((y) => (
              <th key={y.fiscalYear} scope="col">
                {y.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pacing.months.map((m) => (
            <tr key={m.label}>
              <th scope="row">{m.label}</th>
              {m.monthly.map((v, i) => (
                <td key={i}>{v === null ? "—" : formatCurrency(v)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Home card: how this fiscal year's giving is adding up against the two before
 * it, with the key numbers compared like for like against last year. Renders
 * nothing when the feature is off for the organisation.
 */
export function GivingPacingCard() {
  const [result, setResult] = React.useState<GivingPacingResult | null>(null)
  const request = React.useRef(0)

  const load = React.useCallback(() => {
    const id = ++request.current
    getGivingPacing()
      .then((r) => {
        if (request.current === id) setResult(r)
      })
      .catch(() => {
        if (request.current === id) setResult({ enabled: true, ok: false, error: "Could not load giving pacing." })
      })
  }, [])

  React.useEffect(() => {
    load()
    const counter = request
    return () => {
      counter.current++ // ignore any answer that arrives after the card is gone
    }
  }, [load])

  // Nothing until we know the feature is on, so an organisation without it never sees a flash of the card.
  if (!result || !result.enabled) return null

  const pacing = result.ok ? result.pacing : null
  const empty = pacing ? pacing.years.every((y) => y.gifts === 0) : false

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <TrendingUp className="size-4 text-muted-foreground" strokeWidth={1.5} />
          Giving pacing
        </CardTitle>
        {pacing && !empty && (
          <CardDescription>
            {pacing.years[2].label} so far ({shortDate(pacing.thisYear.start)} – {shortDate(pacing.thisYear.end)}),
            compared with the same dates last year.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        {!result.ok && (
          <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
            <span>{result.error}</span>
            <Button variant="outline" size="sm" onClick={() => load()}>
              Try again
            </Button>
          </div>
        )}

        {pacing && empty && (
          <p className="text-sm text-muted-foreground">
            No gifts in the last three years yet. Once gifts are recorded, this shows how the year is adding up
            against the ones before it.
          </p>
        )}

        {pacing && !empty && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 @3xl/main:grid-cols-5">
              <Metric label="Raised" value={wholeCurrency(pacing.metrics.raised.value)} metric={pacing.metrics.raised} />
              <Metric
                label="Donors"
                value={pacing.metrics.donors.value.toLocaleString()}
                metric={pacing.metrics.donors}
              />
              <Metric
                label="Gifts per donor"
                value={pacing.metrics.giftsPerDonor.value.toFixed(1)}
                metric={pacing.metrics.giftsPerDonor}
              />
              <Metric
                label="Average gift"
                value={wholeCurrency(pacing.metrics.averageGift.value)}
                metric={pacing.metrics.averageGift}
              />
              <Metric
                label="Median gift"
                value={wholeCurrency(pacing.metrics.medianGift.value)}
                metric={pacing.metrics.medianGift}
              />
            </div>
            <Charts pacing={pacing} />
          </div>
        )}
      </CardContent>
    </Card>
  )
}
