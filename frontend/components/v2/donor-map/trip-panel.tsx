"use client"

/** "Plan a trip": three fields, then the trip found (summary, ordered stops, Google Maps link). */

import * as React from "react"
import { ExternalLink } from "lucide-react"
import { toast } from "sonner"

import { Field, INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { StopList } from "@/components/v2/donor-map/stop-list"
import {
  atLeastLabel,
  drivingLine,
  leftOffLine,
  nearLine,
  noMatchLine,
  overflowLine,
  peopleLine,
  placeShortName,
  withinLabel,
} from "@/lib/donor-map/format"
import { googleMapsHref } from "@/lib/donor-map/google-maps"
import {
  AT_LEAST_CHOICES,
  WITHIN_CHOICES,
  type LatLng,
  type MapPerson,
  type TripPlan,
  type TripState,
} from "@/lib/donor-map/types"

export type TripStatus = "idle" | "planning" | "place_not_found" | "limited" | "error"

interface TripPanelProps {
  fields: TripState
  onFieldsChange: (next: TripState) => void
  onPlan: (fields: TripState) => void
  status: TripStatus
  trip: TripPlan | null
  people: ReadonlyMap<string, MapPerson>
  today: string
  meterOn: boolean
  selectedId: string | null
  onSelect: (id: string | null) => void
  onRetry: () => void
}

export function TripPanel(props: TripPanelProps) {
  const { fields, onFieldsChange, onPlan, status, trip, people, today, meterOn, selectedId, onSelect, onRetry } = props
  const uid = React.useId()
  const headingId = `${uid}-heading`
  const whereId = `${uid}-where`
  const helpId = `${uid}-help`
  const errorId = `${uid}-error`
  const withinId = `${uid}-within`
  const atLeastId = `${uid}-at-least`
  const notFound = status === "place_not_found"
  const planning = status === "planning"
  const hasStops = trip !== null && trip.stops.length > 0

  // The route, from the stops whose people are known, in visiting order.
  let href: string | null = null
  if (trip !== null) {
    const points: LatLng[] = []
    for (const stop of trip.stops) {
      const person = people.get(stop.id)
      if (person) points.push({ lat: person.lat, lng: person.lng })
    }
    href = googleMapsHref(trip.place, points)
  }

  function copy() {
    if (href === null) return
    navigator.clipboard.writeText(href).then(
      () => toast("Link copied"),
      () => toast.error("Couldn't copy the link.")
    )
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    onPlan(fields)
  }

  let result: React.ReactNode = null
  if (trip === null) {
    // An error or the rate-limit message stands alone; the hint would only repeat the form.
    result =
      status === "error" || status === "limited" ? null : (
        <p data-testid="trip-empty" className="m-0 text-ink-2">
          Type a place to see who is nearby.
        </p>
      )
  } else {
    const place = placeShortName(trip.place.label)
    const overflow = overflowLine({ matched: trip.matched, stops: trip.stops.length, meterOn })
    const left = leftOffLine(trip.leftOff.length, trip.within)
    result = (
      <>
        <p data-testid="trip-near" className="m-0 text-sm/5 text-ink-2">
          {nearLine(trip.place.label)}
        </p>
        {trip.stops.length === 0 ? (
          <div data-testid="trip-none" className="flex flex-col gap-1">
            <p className="m-0 text-ink">{noMatchLine({ place, within: trip.within, atLeast: trip.atLeast })}</p>
            <p className="m-0 text-ink-2">
              {trip.atLeast === "anyone" ? "Try a wider distance." : "Try a wider distance or a lower amount."}
            </p>
          </div>
        ) : (
          <>
            <div data-testid="trip-summary" className="flex flex-col gap-1 rounded-2xl bg-surface p-4">
              <p data-testid="trip-people" className="m-0 text-lg/7 font-bold">
                {peopleLine(trip.stops.length)}
              </p>
              <p data-testid="trip-driving" className="m-0 text-ink-2">
                {drivingLine({ totalMinutes: trip.totalMinutes, stops: trip.stops.length, place })}
              </p>
              {overflow !== null && (
                <p data-testid="trip-overflow" className="m-0 text-ink-2">
                  {overflow}
                </p>
              )}
              {trip.totalMinutes === null && (
                <div>
                  <button type="button" onClick={onRetry} className={BTN_TEXT}>
                    Try again
                  </button>
                </div>
              )}
            </div>
            <StopList
              trip={trip}
              people={people}
              today={today}
              meterOn={meterOn}
              selectedId={selectedId}
              onSelect={onSelect}
            />
            {left !== null && (
              <p data-testid="trip-left-off" className="m-0 text-ink-2">
                {left}
              </p>
            )}
            {href !== null && (
              <div className="flex flex-col gap-3">
                <a
                  data-testid="trip-google"
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${BTN_PRIMARY} w-full`}
                >
                  Open in Google Maps
                  <ExternalLink aria-hidden="true" size={18} strokeWidth={1.75} />
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
                <button type="button" data-testid="trip-copy" onClick={copy} className={`${BTN_SECONDARY} w-full`}>
                  Copy link
                </button>
              </div>
            )}
          </>
        )}
      </>
    )
  }

  return (
    <section
      aria-labelledby={headingId}
      data-testid="trip-panel"
      // From 1024px the panel is exactly as tall as the map column beside it and its stops scroll inside it,
      // so the page never scrolls past the map (its wrapper in donor-map-v2.tsx is `lg:relative`).
      className="flex min-w-0 flex-col gap-5 rounded-[20px] border border-border p-6 lg:absolute lg:inset-0 lg:overflow-y-auto lg:overscroll-contain"
    >
      <h2 id={headingId} className="m-0 text-xl/7 font-bold">
        Plan a trip
      </h2>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field id={whereId} label="Where">
          <input
            id={whereId}
            type="text"
            data-testid="trip-where"
            maxLength={120}
            autoComplete="off"
            enterKeyHint="search"
            value={fields.where}
            onChange={(e) => onFieldsChange({ ...fields, where: e.target.value })}
            aria-invalid={notFound || undefined}
            aria-describedby={notFound ? `${helpId} ${errorId}` : helpId}
            className={INPUT}
          />
          <p id={helpId} className="m-0 text-sm/5 text-ink-2">
            A town, a zip code or an address
          </p>
          {notFound && (
            <p id={errorId} role="alert" data-testid="trip-where-error" className="m-0 text-base text-red">
              We couldn&apos;t find that place. Try a town and state, or a zip code.
            </p>
          )}
        </Field>
        <Field id={withinId} label="Within">
          <select
            id={withinId}
            data-testid="trip-within"
            value={String(fields.within)}
            onChange={(e) => {
              const next = WITHIN_CHOICES.find((w) => String(w) === e.target.value)
              if (next !== undefined) onFieldsChange({ ...fields, within: next })
            }}
            className={INPUT}
          >
            {WITHIN_CHOICES.map((w) => (
              <option key={w} value={String(w)}>
                {withinLabel(w)}
              </option>
            ))}
          </select>
        </Field>
        <Field id={atLeastId} label="Giving at least">
          <select
            id={atLeastId}
            data-testid="trip-at-least"
            value={String(fields.atLeast)}
            onChange={(e) => {
              const next = AT_LEAST_CHOICES.find((a) => String(a) === e.target.value)
              if (next !== undefined) onFieldsChange({ ...fields, atLeast: next })
            }}
            className={INPUT}
          >
            {AT_LEAST_CHOICES.map((a) => (
              <option key={String(a)} value={String(a)}>
                {atLeastLabel(a)}
              </option>
            ))}
          </select>
        </Field>
        <button
          type="submit"
          data-testid="trip-find"
          disabled={planning}
          className={`${hasStops ? BTN_SECONDARY : BTN_PRIMARY} w-full`}
        >
          {planning ? "Finding people…" : "Find people"}
        </button>
      </form>
      {status === "limited" && (
        <p role="alert" data-testid="trip-limited" className="m-0 text-ink">
          That&apos;s a lot of trips at once. Give it a minute, then try again.
        </p>
      )}
      {status === "error" && (
        <div data-testid="trip-error" className="flex flex-wrap items-center gap-x-2">
          <p className="m-0 text-ink-2">Couldn&apos;t load this.</p>
          <button type="button" onClick={onRetry} className={BTN_TEXT}>
            Try again
          </button>
        </div>
      )}
      {result}
    </section>
  )
}
