"use client"

import * as React from "react"
import Link from "next/link"

import { Chip } from "@/components/v2/chip"
import { PaceChart } from "@/components/v2/campaigns/pace-chart"
import { ProgressBar } from "@/components/v2/campaigns/progress-bar"
import { BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { ScoutLine } from "@/components/v2/scout-line"
import { datesLine, largestGiftText, leadPill, percentOf } from "@/lib/campaigns/format"
import { computePace } from "@/lib/campaigns/pace"
import { scoutLine } from "@/lib/campaigns/scout"
import { cardParts } from "@/lib/campaigns/status"
import type { Campaign, DayTotal, IsoDate, Section } from "@/lib/campaigns/types"
import { isDonorId } from "@/lib/donors-list/format"
import { money } from "@/lib/donor-profile/format"
import { cn } from "@/lib/utils"

interface LeadCardProps {
  campaign: Campaign
  today: IsoDate
  days: Section<DayTotal[]> | null | "pending"
  onEdit: () => void
  onRetry: () => void
  headingRef: React.Ref<HTMLHeadingElement>
}

function Bar({ className }: { className: string }) {
  return <div className={cn("animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none", className)} />
}

export function LeadCard({ campaign: c, today, days, onEdit, onRetry, headingRef }: LeadCardProps) {
  const parts = cardParts(c, today)
  const loaded = days !== null && days !== "pending" && days.ok ? days.data : null
  const pending = days === "pending" && parts.needsDays
  const pace =
    parts.pace && loaded && c.goal !== null && c.startsOn && c.endsOn
      ? computePace({ goal: c.goal, startsOn: c.startsOn, endsOn: c.endsOn, days: loaded, today })
      : null
  const pill = leadPill(c, today)
  const dates = datesLine(c, today)
  const largest = c.largest ? largestGiftText(c.largest) : null

  const figures = (
    <dl className="m-0 flex flex-col gap-4 sm:flex-row sm:flex-wrap lg:flex-col lg:gap-5">
      <div className="flex flex-col gap-0.5">
        <dt className="text-sm leading-5 text-ink-2">People who gave</dt>
        <dd className="m-0 font-semibold tabular-nums">{c.people.toLocaleString("en-US")}</dd>
      </div>
      <div className="flex flex-col gap-0.5">
        <dt className="text-sm leading-5 text-ink-2">Gifts</dt>
        <dd className="m-0 font-semibold tabular-nums">{c.gifts.toLocaleString("en-US")}</dd>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <dt className="text-sm leading-5 text-ink-2">Largest gift</dt>
        <dd className="m-0 min-w-0 font-semibold break-words tabular-nums">
          {largest ? (
            <>
              {largest.amount}
              {largest.who && (
                <>
                  {" · "}
                  {largest.donorId && isDonorId(largest.donorId) ? (
                    <Link
                      prefetch={false}
                      href={`/dashboard/donors/${largest.donorId}`}
                      className={cn(LINK_FOCUS, "text-indigo-text underline")}
                    >
                      {largest.who}
                    </Link>
                  ) : (
                    <span className="font-normal">{largest.who}</span>
                  )}
                </>
              )}
            </>
          ) : (
            "—"
          )}
        </dd>
      </div>
    </dl>
  )

  return (
    <section
      aria-labelledby="campaign-lead-heading"
      data-testid="campaign-lead"
      className="flex min-w-0 flex-col gap-5 rounded-[20px] border border-border p-5 sm:p-8"
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2
            id="campaign-lead-heading"
            ref={headingRef}
            tabIndex={-1}
            className="m-0 min-w-0 text-2xl leading-8 font-bold break-words outline-none"
          >
            {c.name}
          </h2>
          {pill && <Chip variant="neutral">{pill}</Chip>}
        </div>
        {dates && <p className="m-0 text-ink-2">{dates}</p>}
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span data-testid="campaign-raised" className="text-[44px] leading-[52px] font-bold tabular-nums">
            {money(c.raised)}
          </span>
          {c.goal !== null ? (
            <span className="text-ink-2 tabular-nums">
              raised of {money(c.goal)} · {percentOf(c.raised, c.goal)}%
            </span>
          ) : (
            <>
              <span className="text-ink-2">raised</span>
              <button type="button" onClick={onEdit} className={cn(BTN_TEXT, "-ml-2")}>
                Set a goal
              </button>
            </>
          )}
        </div>
        {parts.bar && <ProgressBar campaign={c} />}
      </div>

      {pending ? (
        <Bar className="h-[27px] w-full max-w-[58ch]" />
      ) : (
        <ScoutLine dot data-testid="campaign-scout-line">
          {scoutLine(c, pace, today)}
        </ScoutLine>
      )}

      {parts.chart ? (
        <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_200px] lg:gap-10">
          <div className="min-w-0">
            {days === "pending" || days === null ? (
              <Bar className="h-[240px] w-full" />
            ) : !days.ok ? (
              <SectionError onRetry={onRetry} />
            ) : pace && c.goal !== null && c.startsOn && c.endsOn ? (
              <PaceChart
                campaign={{ name: c.name, goal: c.goal, startsOn: c.startsOn, endsOn: c.endsOn }}
                days={days.data}
                today={today}
                pace={pace}
              />
            ) : null}
          </div>
          {figures}
        </div>
      ) : (
        figures
      )}

      <div className="flex">
        <button type="button" onClick={onEdit} className={cn(BTN_TEXT, "-ml-2")}>
          Change goal or dates
        </button>
      </div>
    </section>
  )
}
