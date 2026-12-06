"use client"

import * as React from "react"

import { CapacityDialog } from "@/components/v2/donor/capacity-dialog"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { ProfileMeterControls } from "@/components/v2/meter-toggle/profile-meter-controls"
import { ScoutLine } from "@/components/v2/scout-line"
import { RecordAskDialog } from "@/components/meter/record-ask-dialog"
import type { MeterChoiceView } from "@/app/actions/donor-profile"
import type { Section } from "@/app/actions/home"
import type { DonorBriefing } from "@/lib/donor-briefing"
import type { ProfileDonor, StandingView } from "@/lib/donor-profile/types"
import { cn } from "@/lib/utils"

const BRIEFING_FAILED = "Scout couldn't write a briefing just now."

type BriefingState =
  | { status: "idle" }
  | { status: "loading"; previous: DonorBriefing | null }
  | { status: "ready"; briefing: DonorBriefing }
  | { status: "error"; message: string }

interface WhereThingsStandProps {
  donor: ProfileDonor
  standing: Section<StandingView>
  meterChoice?: MeterChoiceView | null
  onRetry: () => void
  onChanged: () => void
}

export function WhereThingsStand({ donor, standing, meterChoice = null, onRetry, onChanged }: WhereThingsStandProps) {
  const [askOpen, setAskOpen] = React.useState(false)
  const [capacityOpen, setCapacityOpen] = React.useState(false)
  const [briefing, setBriefing] = React.useState<BriefingState>({ status: "idle" })
  const request = React.useRef<AbortController | null>(null)

  React.useEffect(() => () => request.current?.abort(), [])

  const generate = React.useCallback(async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setBriefing((prev) => ({ status: "loading", previous: prev.status === "ready" ? prev.briefing : null }))
    try {
      const res = await fetch(`/api/donors/${donor.id}/insights`, { signal: controller.signal })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.message ?? body.error ?? BRIEFING_FAILED)
      setBriefing({ status: "ready", briefing: body as DonorBriefing })
    } catch (err) {
      if (controller.signal.aborted) return
      setBriefing({ status: "error", message: err instanceof Error && err.message ? err.message : BRIEFING_FAILED })
    }
  }, [donor.id])

  const loading = briefing.status === "loading"
  const shown = briefing.status === "ready" ? briefing.briefing : briefing.status === "loading" ? briefing.previous : null

  let body: React.ReactNode
  if (!standing.ok) {
    body = <SectionError onRetry={onRetry} />
  } else {
    const { summary, meter } = standing.data
    body = (
      <div className="flex flex-col gap-6">
        <ScoutLine dot size="summary" data-testid="standing-summary">
          {summary}
        </ScoutLine>

        {meter && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <h3 className="m-0 text-lg leading-[26px] font-semibold">Meter</h3>
              <span
                data-testid="meter-count"
                className={cn(
                  "font-semibold tabular-nums",
                  meter.ready && "rounded-full bg-marigold-soft px-3 text-marigold-ink"
                )}
              >
                {meter.countLabel}
              </span>
            </div>
            <div
              role="img"
              aria-label={meter.ariaLabel}
              data-testid="meter-track"
              className="flex h-3.5 gap-[3px] overflow-hidden rounded-full bg-surface-2"
            >
              {meter.segments.map((segment) => (
                <div
                  key={segment.key}
                  data-testid="meter-segment"
                  aria-hidden="true"
                  className={cn(
                    "h-full min-w-[3px]",
                    meter.ready ? "bg-marigold" : "bg-indigo",
                    segment.carried && "opacity-55"
                  )}
                  style={{ width: `${segment.widthPct}%` }}
                />
              ))}
            </div>
            {meter.segments.length > 0 && (
              <p className="m-0 text-sm leading-5 text-ink-2">
                {meter.segments.map((s) => s.label).join(" · ")}
              </p>
            )}
            {meter.hint !== null && (
              <p data-testid="meter-hint" className="m-0 text-base leading-6 text-ink">
                {meter.hint}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {meter && (
            <button
              type="button"
              data-testid="standing-record-ask"
              className={BTN_SECONDARY}
              onClick={() => setAskOpen(true)}
            >
              Record an ask
            </button>
          )}
          {meter && (
            <button
              type="button"
              data-testid="standing-capacity"
              className={BTN_TEXT}
              onClick={() => setCapacityOpen(true)}
            >
              {`Change what full means (${meter.capacity})`}
            </button>
          )}
          <button
            type="button"
            data-testid="standing-briefing"
            className={BTN_TEXT}
            disabled={loading}
            onClick={() => void generate()}
          >
            {loading ? "Asking Scout…" : briefing.status === "ready" ? "Ask again" : "Ask Scout for a briefing"}
          </button>
        </div>

        <div data-testid="briefing" aria-live="polite" className="flex flex-col gap-4 empty:-mt-6">
          {shown && (
            <>
              {shown.summary && <ScoutLine dot>{shown.summary}</ScoutLine>}
              <div className="flex flex-col gap-1">
                <h4 className="m-0 text-sm leading-5 font-semibold text-ink-2">Giving</h4>
                <ScoutLine>{shown.givingHistory}</ScoutLine>
              </div>
              {shown.lastConversation !== null && (
                <div className="flex flex-col gap-1">
                  <h4 className="m-0 text-sm leading-5 font-semibold text-ink-2">Last conversation</h4>
                  <ScoutLine>{shown.lastConversation}</ScoutLine>
                </div>
              )}
              {shown.talkingPoints.length > 0 && (
                <div className="flex flex-col gap-1">
                  <h4 className="m-0 text-sm leading-5 font-semibold text-ink-2">Talking points</h4>
                  <ul className="m-0 flex list-disc flex-col gap-1 pl-5 marker:text-ink-3">
                    {shown.talkingPoints.map((point, i) => (
                      <li key={i}>
                        <ScoutLine>{point}</ScoutLine>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
          {briefing.status === "error" && (
            <div className="flex flex-wrap items-center gap-x-2">
              <p className="m-0 text-ink-2">{briefing.message}</p>
              <button type="button" className={BTN_TEXT} onClick={() => void generate()}>
                Try again
              </button>
            </div>
          )}
        </div>

        {meter && (
          <>
            <RecordAskDialog
              donorId={donor.id}
              donorName={donor.name}
              meter={meter.ask}
              open={askOpen}
              onOpenChange={setAskOpen}
              onSaved={onChanged}
            />
            <CapacityDialog
              donorId={donor.id}
              donorName={donor.name}
              capacity={meter.capacity}
              suggestedCapacity={meter.suggestedCapacity}
              capacitySource={meter.capacitySource}
              open={capacityOpen}
              onOpenChange={setCapacityOpen}
              onSaved={onChanged}
            />
          </>
        )}
      </div>
    )
  }

  return (
    <section className="h-full rounded-[20px] border border-border p-6 md:p-8">
      <h2 className="sr-only">Where things stand</h2>
      <div className="flex flex-col gap-6">
        {body}
        {/* Outside the section's own load, so a person can be switched on even when it failed. */}
        <ProfileMeterControls
          choice={meterChoice}
          donorId={donor.id}
          firstName={donor.firstName ?? donor.shortName}
          onChanged={onChanged}
        />
      </div>
    </section>
  )
}
