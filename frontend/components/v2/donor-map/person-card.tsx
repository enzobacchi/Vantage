"use client"

/**
 * The selected person: a card over the map (in the page below 768px) with their numbers, Scout's line, their
 * newest note with a box to add one, and Open profile. A note is saved through the profile's own action
 * (`logCall`), so someone working down the map can write notes without leaving it.
 */

import * as React from "react"
import Link from "next/link"
import { ChevronRight, X } from "lucide-react"
import { toast } from "sonner"

import { getDonorPreviewV2, getDonorsPageV2 } from "@/app/actions/donors-list"
import { logCall } from "@/app/donors/[id]/actions"
import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { ScoutLine } from "@/components/v2/scout-line"
import { reasonWords, townLabel } from "@/lib/donor-map/format"
import { milesBetween } from "@/lib/donor-map/geo"
import type { MapPerson, TripPlan } from "@/lib/donor-map/types"
import { money } from "@/lib/donor-profile/format"
import { initialsOf, isDonorId, lastGiftCell, meterPercent, meterText } from "@/lib/donors-list/format"
import type { DonorPreview } from "@/lib/donors-list/types"
import type { NoteView } from "@/lib/donor-profile/types"

interface PersonCardProps {
  person: MapPerson
  trip: TripPlan | null
  today: string
  meterOn: boolean
  /** Bumped when the page reloads or a touchpoint is logged: the card reads again, quietly. */
  reloadKey: number
  onClose: () => void
  /** Half-typed notes by person, kept by the page so closing the card or picking someone else loses none. */
  drafts: ReadonlyMap<string, string>
  onDraft: (donorId: string, text: string) => void
  /** Called as Open profile is pressed, before the profile opens. */
  onOpenProfile?: (e: React.MouseEvent<HTMLAnchorElement>) => void
}

type Failure = { donorId: string; kind: "not_found" | "error" }
/** `amount` is null when the figure could not be read. */
type Given = { donorId: string; amount: number | null }

function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

const EMPTY_NOTE = "Write the note first."

/**
 * The person's newest note and a box to add one. Keyed by person by its parent, so a save in flight for one
 * person never clears another's box; the half-typed text is kept per person by the page.
 */
function MapNote({
  donorId,
  newest,
  draft,
  onDraft,
  onSaved,
}: {
  donorId: string
  newest: NoteView | null
  draft: string
  onDraft: (text: string) => void
  onSaved: () => void
}) {
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  // A ref as well as state: two presses before the next render must not save the note twice.
  const savingRef = React.useRef(false)
  const areaRef = React.useRef<HTMLTextAreaElement>(null)
  const fieldId = `map-note-${donorId}`
  const errorId = `${fieldId}-error`

  async function save(e?: React.FormEvent) {
    e?.preventDefault()
    if (savingRef.current) return
    const trimmed = draft.trim()
    if (!trimmed) {
      setError(EMPTY_NOTE)
      areaRef.current?.focus()
      return
    }
    setError(null)
    savingRef.current = true
    setSaving(true)
    try {
      await logCall(donorId, trimmed)
      toast.success("Note saved")
      onDraft("")
      onSaved()
    } catch {
      setError("Couldn't save the note. Try again.")
      areaRef.current?.focus()
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <div data-testid="map-card-notes" className="flex flex-col gap-3 border-t border-border pt-4">
      <div className="flex flex-col gap-1">
        <h3 className="m-0 text-sm/5 font-semibold text-ink">Things to remember</h3>
        {newest === null ? (
          <p data-testid="map-card-note-none" className="m-0 text-ink-2">
            Nothing saved yet.
          </p>
        ) : (
          <>
            <p
              data-testid="map-card-note"
              className="m-0 line-clamp-3 font-medium break-words whitespace-pre-wrap text-ink"
            >
              {newest.text}
            </p>
            <p className="m-0 text-sm/5 text-ink-2">{newest.sourceLabel}</p>
          </>
        )}
      </div>
      <form onSubmit={(e) => void save(e)} noValidate className="flex flex-col gap-2">
        <label htmlFor={fieldId} className="font-semibold text-ink">
          Add a note
        </label>
        <textarea
          ref={areaRef}
          id={fieldId}
          data-testid="map-card-note-text"
          rows={3}
          value={draft}
          // Read only while saving, so nothing typed meanwhile is cleared with the saved note.
          readOnly={saving}
          aria-busy={saving || undefined}
          onChange={(e) => {
            onDraft(e.target.value)
            if (error === EMPTY_NOTE) setError(null)
          }}
          onKeyDown={(e) => {
            // Cmd or Ctrl and Enter saves; Enter alone starts a new line.
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save()
          }}
          aria-invalid={error === EMPTY_NOTE ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="w-full resize-y rounded-xl border border-border-strong bg-background p-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
        />
        {error && (
          <p id={errorId} role="alert" className="m-0 text-base text-red">
            {error}
          </p>
        )}
        <button type="submit" data-testid="map-card-note-save" disabled={saving} className={`${BTN_SECONDARY} w-full`}>
          {saving ? "Saving…" : "Save note"}
        </button>
      </form>
    </div>
  )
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

export function PersonCard({
  person,
  trip,
  today,
  meterOn,
  reloadKey,
  onClose,
  drafts,
  onDraft,
  onOpenProfile,
}: PersonCardProps) {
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
        {isDonorId(donorId) && (
          <MapNote
            key={donorId}
            donorId={donorId}
            newest={current.notes[0] ?? null}
            draft={drafts.get(donorId) ?? ""}
            onDraft={(text) => onDraft(donorId, text)}
            onSaved={() => void load()}
          />
        )}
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
          href={`/dashboard/donors/${person.id}?from=map`}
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
