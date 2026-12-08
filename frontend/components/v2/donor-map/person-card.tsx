"use client"

/** The selected person: a card over the map (in the page below 768px) with their numbers, Scout's line and Open profile. */

import * as React from "react"
import Link from "next/link"
import { ChevronRight, X } from "lucide-react"

import { getDonorPreviewV2, getDonorsPageV2 } from "@/app/actions/donors-list"
import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { ScoutLine } from "@/components/v2/scout-line"
import { reasonWords, townLabel } from "@/lib/donor-map/format"
import { milesBetween } from "@/lib/donor-map/geo"
import type { MapPerson, TripPlan } from "@/lib/donor-map/types"
import { money } from "@/lib/donor-profile/format"
import { initialsOf, isDonorId, lastGiftCell, meterPercent, meterText } from "@/lib/donors-list/format"
import type { DonorPreview } from "@/lib/donors-list/types"

interface PersonCardProps {
  person: MapPerson
  trip: TripPlan | null
  today: string
  meterOn: boolean
  /** Bumped when the page reloads or a touchpoint is logged: the card reads again, quietly. */
  reloadKey: number
  onClose: () => void
  /** Called as Open profile is pressed, before the profile opens. */
  onOpenProfile?: (e: React.MouseEvent<HTMLAnchorElement>) => void
}

type Failure = { donorId: string; kind: "not_found" | "error" }
/** `amount` is null when the figure could not be read. */
type Given = { donorId: string; amount: number | null }

function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

function whereLine(person: MapPerson, trip: TripPlan | null): string {
  const town = townLabel(person)
  if (trip === null) return town ?? ""
  const stop = trip.stops.find((s) => s.id === person.id)
  let second: string
  if (stop) {
    second = `Stop ${stop.order}`
  } else {
    // Someone inside the circle whom this trip does not know yet (just added or placed) gets no reason,
    // never a false "more than 25 miles away".
    const known = trip.leftOff.find((l) => l.id === person.id)?.reason
    const reason = known ?? (milesBetween(trip.place, person) > trip.within ? "outside" : null)
    second =
      reason === null
        ? "Not on this trip"
        : `Not on this trip: ${reasonWords(reason, { atLeast: trip.atLeast, within: trip.within })}`
  }
  return town === null ? second : `${town} · ${second}`
}

export function PersonCard({ person, trip, today, meterOn, reloadKey, onClose, onOpenProfile }: PersonCardProps) {
  const donorId = person.id
  const [preview, setPreview] = React.useState<DonorPreview | null>(null)
  const [given, setGiven] = React.useState<Given | null>(null)
  const [failure, setFailure] = React.useState<Failure | null>(null)
  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const [previewResult, pageResult] = await Promise.all([
      getDonorPreviewV2({ donorId, timeZone }).catch(() => null),
      getDonorsPageV2({ ids: [donorId], timeZone }).catch(() => null),
    ])
    if (id !== requestId.current) return
    if (previewResult === null) {
      setFailure({ donorId, kind: "error" })
    } else if (previewResult.ok) {
      setPreview(previewResult.data)
      setFailure(null)
    } else {
      setFailure({ donorId, kind: previewResult.reason === "not_found" ? "not_found" : "error" })
    }
    setGiven({
      donorId,
      amount: pageResult !== null && pageResult.ok ? (pageResult.givenThisYear[donorId] ?? 0) : null,
    })
  }, [donorId])

  // Also runs when `reloadKey` changes: the old content stays until the new answer arrives.
  React.useEffect(() => {
    void Promise.resolve().then(() => load())
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [load, reloadKey])

  const retry = React.useCallback(() => {
    setFailure(null)
    void load()
  }, [load])

  // What belongs to this person; an answer for the one before is never shown.
  const current = preview !== null && preview.donorId === donorId ? preview : null
  const failed = failure !== null && failure.donorId === donorId ? failure.kind : null
  const givenNow = given !== null && given.donorId === donorId ? given : null
  const line = whereLine(person, trip)

  let givenValue: React.ReactNode
  if (givenNow === null) givenValue = <Block className="h-6 w-20" />
  else givenValue = givenNow.amount === null ? "—" : money(givenNow.amount)

  let body: React.ReactNode
  if (current === null && failed === "not_found") {
    body = <p className="m-0 text-ink-2">We couldn&apos;t find this person.</p>
  } else if (current === null && failed === "error") {
    body = <SectionError onRetry={retry} />
  } else if (current === null) {
    body = (
      <div aria-busy="true" className="flex flex-col gap-3">
        <span className="sr-only">Loading</span>
        <Block className="h-5 w-full" />
        <Block className="h-5 w-3/4" />
      </div>
    )
  } else {
    body = (
      <>
        {meterOn && current.meter && (
          <div data-testid="map-card-meter" className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3 text-sm/5">
              <span className="font-semibold text-ink">Meter</span>
              <span
                className={`tabular-nums ${current.meter.fill >= current.meter.capacity ? "font-semibold text-marigold-ink" : "text-ink-2"}`}
              >
                {meterText(current.meter)}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full rounded-full ${current.meter.fill >= current.meter.capacity ? "bg-marigold" : "bg-indigo"}`}
                style={{ width: `${meterPercent(current.meter)}%` }}
              />
            </div>
          </div>
        )}
        <ScoutLine dot size="line" data-testid="map-card-scout">
          {current.scoutLine}
        </ScoutLine>
      </>
    )
  }

  return (
    <section
      aria-label="Selected person"
      data-testid="map-card"
      className="flex flex-col gap-4 rounded-[20px] border border-border bg-background p-5 text-ink shadow-sm"
    >
      <div className="flex items-start gap-3">
        <div
          aria-hidden="true"
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-indigo-soft font-bold text-indigo-text"
        >
          {initialsOf(person.name)}
        </div>
        <div aria-live="polite" className="flex min-w-0 flex-1 flex-col pt-0.5">
          <h2 data-testid="map-card-name" className="m-0 text-lg/7 font-bold break-words">
            {person.name}
          </h2>
          {line !== "" && (
            <p data-testid="map-card-line" className="m-0 text-ink-2">
              {line}
            </p>
          )}
        </div>
        <button
          type="button"
          data-testid="map-card-close"
          aria-label="Close"
          onClick={onClose}
          className="-mt-1 -mr-2 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border-0 bg-transparent text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"
        >
          <X aria-hidden="true" size={20} strokeWidth={1.75} />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="flex min-w-0 flex-col">
          <span className="text-sm/5 text-ink-2">Given this year</span>
          <span data-testid="map-card-given" className="font-semibold tabular-nums">
            {givenValue}
          </span>
        </div>
        <div className="flex min-w-0 flex-col">
          <span className="text-sm/5 text-ink-2">Last gift</span>
          <span data-testid="map-card-last-gift" className="font-semibold tabular-nums">
            {lastGiftCell(person.lastGiftAmount, person.lastGiftDate, today)}
          </span>
        </div>
      </div>
      {body}
      {isDonorId(person.id) && (
        <Link
          prefetch={false}
          data-testid="map-card-open"
          href={`/dashboard/donors/${person.id}`}
          onClick={onOpenProfile}
          className={`${BTN_SECONDARY} w-full`}
        >
          Open profile
          <ChevronRight aria-hidden="true" size={18} strokeWidth={1.75} />
        </Link>
      )}
    </section>
  )
}
