"use client"

import * as React from "react"

import { buildChart, TICK_BASELINE, type ChartLabel, type ChartModel } from "@/lib/campaigns/chart"
import type { Pace } from "@/lib/campaigns/pace"
import type { DayTotal, IsoDate } from "@/lib/campaigns/types"

type ChartCampaign = { name: string; goal: number; startsOn: IsoDate; endsOn: IsoDate }

const MARGIN_X = 12

const TONE: Record<ChartLabel["tone"], string> = {
  ink: "fill-ink",
  muted: "fill-ink-3",
  indigo: "fill-indigo-text",
}

function Drawing({ model, className }: { model: ChartModel; className: string }) {
  return (
    <svg viewBox={model.viewBox} role="img" aria-label={model.summary} className={className}>
      <line
        x1={MARGIN_X}
        x2={model.width - MARGIN_X}
        y1={model.goalY}
        y2={model.goalY}
        className="stroke-ink-3"
        strokeWidth={1}
      />
      {model.todayX !== null && (
        <line
          x1={model.todayX}
          x2={model.todayX}
          y1={model.goalY}
          y2={model.baseY}
          className="stroke-ink-3"
          strokeWidth={1}
          strokeDasharray="1 4"
          strokeLinecap="round"
          opacity={0.6}
        />
      )}
      <path
        d={model.steadyPath}
        fill="none"
        className="stroke-ink-3"
        strokeWidth={1.5}
        strokeDasharray="6 5"
      />
      <path
        d={model.raisedPath}
        fill="none"
        className="stroke-indigo"
        strokeWidth={3.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {model.forecastPath && (
        <path
          d={model.forecastPath}
          fill="none"
          className="stroke-indigo"
          strokeWidth={2}
          strokeDasharray="1 5"
          strokeLinecap="round"
        />
      )}
      {model.dots.map((d) =>
        d.kind === "today" ? (
          <circle key={d.kind} cx={d.x} cy={d.y} r={5.5} className="fill-indigo" />
        ) : (
          <circle
            key={d.kind}
            cx={d.x}
            cy={d.y}
            r={d.kind === "steady" ? 3.5 : 5}
            className={`fill-background ${d.kind === "steady" ? "stroke-ink-3" : "stroke-indigo"}`}
            strokeWidth={2}
          />
        )
      )}
      {model.labels.map((l, i) => (
        <text
          key={i}
          x={l.x}
          y={l.y}
          textAnchor={l.anchor}
          fontSize={l.bold ? 13 : 11}
          fontWeight={l.bold ? 700 : 400}
          // A halo in the page colour, so a line that has to pass behind a label does not strike it through.
          paintOrder="stroke"
          strokeWidth={4}
          strokeLinejoin="round"
          className={`${TONE[l.tone]} stroke-background`}
        >
          {l.text}
        </text>
      ))}
      {model.ticks.map(
        (t, i) =>
          t.text !== "" && (
            <text
              key={i}
              x={t.x}
              y={model.baseY + TICK_BASELINE}
              textAnchor={t.anchor}
              fontSize={t.bold ? 13 : 11}
              fontWeight={t.bold ? 700 : 400}
              className={t.bold ? "fill-ink" : "fill-ink-3"}
            >
              {t.text}
            </text>
          )
      )}
    </svg>
  )
}

function LegendItem({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true" className="shrink-0">
        {children}
      </svg>
      <span>{name}</span>
    </li>
  )
}

/** Draws what `buildChart` returns: a wide drawing when the chart has 576px or more, a narrow one below, with a legend. */
export function PaceChart({
  campaign,
  days,
  today,
  pace,
}: {
  campaign: ChartCampaign
  days: DayTotal[]
  today: IsoDate
  pace: Pace
}) {
  const { name, goal, startsOn, endsOn } = campaign
  const [wide, narrow] = React.useMemo(
    () =>
      (["wide", "narrow"] as const).map((width) =>
        buildChart({ name, goal, startsOn, endsOn, days, today, pace, width })
      ),
    [name, goal, startsOn, endsOn, days, today, pace]
  )
  return (
    // Which drawing shows depends on the room the chart itself has, not on the window:
    // beside the menu the card can be far narrower than the screen.
    <div className="@container flex min-w-0 flex-col gap-3">
      <Drawing model={wide} className="hidden h-auto w-full @xl:block" />
      <Drawing model={narrow} className="block h-auto w-full max-w-[440px] @xl:hidden" />
      <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-sm text-ink-2">
        <LegendItem name="Raised so far">
          <line x1="1" x2="27" y1="5" y2="5" className="stroke-indigo" strokeWidth={3.5} strokeLinecap="round" />
        </LegendItem>
        {wide.forecastPath && (
          <LegendItem name="If giving holds">
            <line
              x1="2"
              x2="27"
              y1="5"
              y2="5"
              className="stroke-indigo"
              strokeWidth={2}
              strokeDasharray="1 5"
              strokeLinecap="round"
            />
          </LegendItem>
        )}
        <LegendItem name="Steady pace to the goal">
          <line x1="1" x2="27" y1="5" y2="5" className="stroke-ink-3" strokeWidth={1.5} strokeDasharray="6 5" />
        </LegendItem>
      </ul>
    </div>
  )
}
