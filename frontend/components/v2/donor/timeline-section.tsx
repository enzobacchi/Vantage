"use client"

import * as React from "react"

import type { Section } from "@/app/actions/home"
import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { filterTimeline } from "@/lib/donor-profile/timeline"
import type { Timeline, TimelineFilter } from "@/lib/donor-profile/types"

const H2 = "m-0 text-xl leading-7 font-bold tracking-[-0.01em]"
const FIRST = 8

const PILL =
  "relative inline-flex h-9 cursor-pointer items-center rounded-full border px-4 font-semibold transition-colors duration-150 ease-out after:absolute after:inset-x-0 after:-inset-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"

const EMPTY_FILTERED: Record<Exclude<TimelineFilter, "all">, string> = {
  touchpoints: "No touchpoints yet.",
  gifts: "No gifts yet.",
  asks: "No asks recorded yet.",
}

export function TimelineSection({
  timeline,
  meterOn,
  canLog,
  onRetry,
}: {
  timeline: Section<Timeline>
  meterOn: boolean
  canLog: boolean
  onRetry: () => void
}) {
  const headingId = React.useId()
  const [filter, setFilter] = React.useState<TimelineFilter>("all")
  const [expanded, setExpanded] = React.useState(false)

  if (!timeline.ok) {
    return (
      <section aria-labelledby={headingId} data-testid="timeline" className="flex flex-col gap-4">
        <h2 id={headingId} className={H2}>
          What has happened
        </h2>
        <SectionError onRetry={onRetry} />
      </section>
    )
  }

  const { rows: allRows, sinceYear } = timeline.data
  const filters: { id: TimelineFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "touchpoints", label: "Touchpoints" },
    { id: "gifts", label: "Gifts" },
    ...(meterOn ? [{ id: "asks" as const, label: "Asks" }] : []),
  ]
  const rows = filterTimeline(allRows, filter)
  const shown = expanded ? rows : rows.slice(0, FIRST)

  return (
    <section aria-labelledby={headingId} data-testid="timeline" className="flex flex-col gap-4">
      <h2 id={headingId} className={H2}>
        What has happened
      </h2>
      <div className="flex flex-wrap gap-2">
        {filters.map((f) => {
          const pressed = filter === f.id
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={pressed}
              data-testid={`timeline-filter-${f.id}`}
              onClick={() => {
                setFilter(f.id)
                setExpanded(false)
              }}
              className={`${PILL} ${
                pressed
                  ? "border-indigo bg-indigo-soft text-indigo-text"
                  : "border-border-strong text-ink-2 hover:bg-surface-2"
              }`}
            >
              {f.label}
            </button>
          )
        })}
      </div>
      {allRows.length === 0 ? (
        <p className="m-0 text-ink-2">
          {canLog ? "Nothing logged yet. Log a touchpoint and it shows here." : "Nothing logged yet."}
        </p>
      ) : rows.length === 0 ? (
        <p className="m-0 text-ink-2">{filter === "all" ? "Nothing logged yet." : EMPTY_FILTERED[filter]}</p>
      ) : (
        <ol className="m-0 flex list-none flex-col p-0">
          {shown.map((row) => (
            <li
              key={row.key}
              data-testid="timeline-row"
              data-kind={row.kind}
              className="flex flex-col gap-1 border-t border-border py-[18px] sm:flex-row sm:gap-4"
            >
              <div className="text-ink-2 tabular-nums sm:w-[104px] sm:shrink-0">{row.dateLabel}</div>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="m-0 break-words">
                  <span className="font-semibold">{row.title}</span>
                  {row.who !== null && (
                    <span data-testid="timeline-who" className="text-ink-2">
                      {" "}
                      {row.who}
                    </span>
                  )}
                </p>
                {row.subject !== null && <p className="m-0 break-words text-ink">{row.subject}</p>}
                {row.note !== null && (
                  <p className="m-0 max-w-[62ch] break-words whitespace-pre-wrap text-ink-2">{row.note}</p>
                )}
              </div>
              {row.effect !== null && (
                <div data-testid="timeline-effect" className="shrink-0 font-semibold tabular-nums">
                  {row.effect}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {rows.length > FIRST && !expanded && (
        <div>
          <button
            type="button"
            data-testid="timeline-more"
            aria-expanded={expanded}
            onClick={() => setExpanded(true)}
            className={BTN_TEXT}
          >
            {sinceYear !== null ? `Everything since ${sinceYear}` : "Show everything"}
          </button>
        </div>
      )}
    </section>
  )
}
