"use client"

import * as React from "react"
import { AlertCircle, ChevronDown } from "lucide-react"

import type { CaptureKindOption } from "@/app/actions/capture"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { Chip } from "@/components/v2/chip"
import { MeterPill } from "@/components/v2/meter-pill"
import type { CardMeter } from "@/lib/capture/resolve"
import { meterLine } from "@/lib/capture/scout"
import {
  MAX_FOLLOW_UP_WHAT_CHARS,
  MAX_REMEMBER_CHARS,
  type CaptureCard as CardData,
  type CapturePerson,
  type DueCheckIn,
} from "@/lib/capture/types"
import { addDays, monthDay } from "@/lib/home/week"

import { MissingPerson, WhichPerson, firstWord } from "./which-person"

const FOLLOW_UP_MAX_DAYS_AHEAD = 730

/** The first two initials of a name, for the avatar. */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = words.slice(0, 2).map((w) => w.charAt(0).toUpperCase())
  return letters.join("") || "?"
}

/** First names, or the full name when two cards are about different people who share a first name. */
export function cardNames(cards: CardData[], people: Record<string, CapturePerson>): Record<string, string> {
  const nameOf = (c: CardData): string => (c.person.status === "matched" ? (people[c.person.personId]?.name ?? c.person.typed) : c.person.typed)
  const firstUse = new Map<string, Set<string>>()
  for (const c of cards) {
    const key = firstWord(nameOf(c)).toLowerCase()
    const who = c.person.status === "matched" ? c.person.personId : `typed:${nameOf(c).toLowerCase()}`
    const set = firstUse.get(key) ?? new Set<string>()
    set.add(who)
    firstUse.set(key, set)
  }
  const out: Record<string, string> = {}
  for (const c of cards) {
    const full = nameOf(c)
    const shared = (firstUse.get(firstWord(full).toLowerCase())?.size ?? 0) > 1
    out[c.key] = shared ? full : firstWord(full) || full
  }
  return out
}

interface CaptureCardProps {
  card: CardData
  /** 1-based position among the cards that will be saved, and how many there are. */
  position: number
  total: number
  /** The name for the group label: first name, or full name when two cards share a first name. */
  label: string
  people: Record<string, CapturePerson>
  dueCheckIns: Record<string, DueCheckIn[]>
  kinds: CaptureKindOption[]
  /** Null when the meter is off for the organisation, or this person has none. */
  meter: CardMeter | null
  /** False when the organisation's meter is off: kinds show no points. */
  showPoints: boolean
  today: string
  /** Everyone the typed words could be (so "Not the right Ruth" can list them again). */
  candidateIds: string[]
  /** How many people the typed words matched in all. */
  matchCount: number
  /** A save that failed for this card, in words. */
  failure: string | null
  disabled: boolean
  onChange: (next: CardData) => void
  onChoosePerson: (personId: string) => Promise<boolean>
  onRemove: () => void
  onRetry: () => void
}

export function CaptureCard({
  card,
  position,
  total,
  label,
  people,
  dueCheckIns,
  kinds,
  meter,
  showPoints,
  today,
  candidateIds,
  matchCount,
  failure,
  disabled,
  onChange,
  onChoosePerson,
  onRemove,
  onRetry,
}: CaptureCardProps) {
  const [changing, setChanging] = React.useState(false)
  // After a person is chosen the list goes away; keyboard focus moves to the button that reopens it.
  const focusChange = React.useRef(false)
  const idPrefix = `capture-${card.key}`
  const person = card.person.status === "matched" ? people[card.person.personId] : undefined
  const kind = kinds.find((k) => k.key === card.kindKey)
  const kindText = `${kind?.label ?? card.kindKey}${showPoints && kind ? ` · +${kind.points}` : ""}`
  const matched = card.person.status === "matched"
  const ambiguous = candidateIds.length > 1

  async function choose(personId: string): Promise<boolean> {
    // Set first: the button that takes the focus is drawn as soon as the person is set.
    focusChange.current = true
    const ok = await onChoosePerson(personId)
    if (ok) setChanging(false)
    else focusChange.current = false
    return ok
  }

  return (
    <div
      role="group"
      aria-label={`${card.planOnly ? "Plan" : "Touchpoint"} ${position} of ${total}, ${label}`}
      data-testid="capture-card"
      data-card-key={card.key}
      className="flex min-w-0 flex-col gap-4 p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {matched && !changing && (
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-indigo-soft text-sm font-semibold text-indigo-text"
              >
                {initialsOf(person?.name ?? card.person.typed)}
              </span>
              <div className="flex min-w-0 flex-col">
                <span className="text-base leading-6 font-semibold break-words text-ink" data-testid="card-name">
                  {person?.name ?? card.person.typed}
                </span>
                {person?.town && <span className="text-sm break-words text-ink-2">{person.town}</span>}
              </div>
              <button
                type="button"
                ref={(el) => {
                  if (el && focusChange.current) {
                    focusChange.current = false
                    el.focus()
                  }
                }}
                onClick={() => setChanging(true)}
                disabled={disabled}
                className={`${BTN_TEXT} shrink-0`}
                data-testid="card-change"
              >
                {ambiguous ? `Not the right ${firstWord(card.person.typed)}` : "Change"}
              </button>
            </div>
          )}
          {matched && changing && (
            <WhichPerson
              typed={card.person.typed}
              candidateIds={candidateIds}
              matchCount={matchCount}
              currentId={card.person.status === "matched" ? card.person.personId : null}
              people={people}
              dueCheckIns={dueCheckIns}
              today={today}
              onChoose={choose}
              onKeep={() => setChanging(false)}
              idPrefix={idPrefix}
            />
          )}
          {card.person.status === "choose" && (
            <WhichPerson
              typed={card.person.typed}
              candidateIds={card.person.candidateIds}
              matchCount={card.person.matchCount}
              currentId={null}
              people={people}
              dueCheckIns={dueCheckIns}
              today={today}
              onChoose={choose}
              idPrefix={idPrefix}
            />
          )}
          {card.person.status === "missing" && <MissingPerson typed={card.person.typed} onChoose={choose} idPrefix={idPrefix} />}
        </div>
        <button type="button" onClick={onRemove} disabled={disabled} className={`${BTN_TEXT} shrink-0`} data-testid="card-remove">
          Remove
        </button>
      </div>

      {failure && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-red">
          <span className="inline-flex items-center gap-2 font-semibold">
            <AlertCircle aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
            {failure}
          </span>
          <button type="button" onClick={onRetry} disabled={disabled} className={BTN_TEXT}>
            Try again
          </button>
        </div>
      )}

      {card.planOnly ? (
        <div data-testid="card-plan">
          <Chip variant="neutral">Plan for later · nothing logged</Chip>
        </div>
      ) : (
        <div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={disabled}
                data-testid="card-kind"
                aria-label={`Kind: ${kindText}`}
                className="inline-flex h-11 max-w-full cursor-pointer items-center gap-2 rounded-full border border-border-strong bg-background px-4 text-sm font-semibold text-ink transition-colors duration-150 ease-out hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
              >
                <span className="truncate">{kindText}</span>
                <ChevronDown aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-72 min-w-48">
              <DropdownMenuRadioGroup value={card.kindKey} onValueChange={(key) => onChange({ ...card, kindKey: key })}>
                {kinds.map((k) => (
                  <DropdownMenuRadioItem key={k.key} value={k.key} className="min-h-11 text-base">
                    {k.label}
                    {showPoints ? ` · +${k.points}` : ""}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      <p className="m-0 text-base leading-6 break-words text-ink-2" data-testid="card-words">
        &ldquo;{card.words}&rdquo;
      </p>

      {meter && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="card-meter">
          <MeterPill fill={meter.after} capacity={meter.capacity} />
          <span className="text-sm text-ink-2 tabular-nums">
            {meterLine(meter)}
          </span>
          {meter.filled && <Chip variant="ready">Ready to ask</Chip>}
        </div>
      )}

      <div className="flex flex-col">
        {!card.planOnly && (
          <RememberRow value={card.remember} onChange={(remember) => onChange({ ...card, remember })} disabled={disabled} />
        )}
        <FollowUpRow
          value={card.followUp}
          droppedPast={card.followUpDroppedPast}
          today={today}
          onChange={(followUp) => onChange({ ...card, followUp, followUpDroppedPast: followUp ? false : card.followUpDroppedPast })}
          disabled={disabled}
        />
      </div>

      {card.checkIn && (
        <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-base text-ink">
          <Checkbox
            checked={card.checkInTicked}
            onCheckedChange={(checked) => onChange({ ...card, checkInTicked: checked === true })}
            disabled={disabled}
            data-testid="card-checkin"
            className="mt-1"
          />
          <span className="min-w-0 break-words">
            Mark today&apos;s check-in done ({card.checkIn.subject}, {card.checkIn.dueDate < today ? `overdue since ${monthDay(card.checkIn.dueDate)}` : "due today"})
          </span>
        </label>
      )}
    </div>
  )
}

const ROW = "grid min-h-11 grid-cols-1 items-center gap-x-3 gap-y-1 py-1 sm:grid-cols-[8rem_minmax(0,1fr)_auto]"
const ROW_LABEL = "text-base font-semibold text-ink-2"

function RememberRow({ value, onChange, disabled }: { value: string | null; onChange: (next: string | null) => void; disabled: boolean }) {
  const [editing, setEditing] = React.useState(false)
  const [draft, setDraft] = React.useState("")
  const id = React.useId()

  function start() {
    setDraft(value ?? "")
    setEditing(true)
  }
  function commit() {
    const text = draft.trim()
    onChange(text === "" ? null : text.slice(0, MAX_REMEMBER_CHARS))
    setEditing(false)
  }

  if (editing) {
    return (
      <form
        className="flex flex-col gap-2 py-2"
        onSubmit={(e) => {
          e.preventDefault()
          commit()
        }}
      >
        <label htmlFor={id} className={ROW_LABEL}>
          To remember
        </label>
        <input id={id} type="text" maxLength={MAX_REMEMBER_CHARS} value={draft} onChange={(e) => setDraft(e.target.value)} className={INPUT} autoFocus />
        <div className="flex gap-2">
          <button type="submit" className={BTN_TEXT}>
            Save
          </button>
          <button type="button" onClick={() => setEditing(false)} className={BTN_TEXT}>
            Cancel
          </button>
        </div>
      </form>
    )
  }
  return (
    <div className={ROW} data-testid="card-remember">
      <span className={ROW_LABEL}>To remember</span>
      <span className="min-w-0 break-words text-ink" data-testid="card-remember-text">
        {value ?? <span className="text-ink-2">Nothing to remember</span>}
      </span>
      <span className="flex items-center">
        <button type="button" onClick={start} disabled={disabled} className={BTN_TEXT}>
          {value ? "Change" : "Add"}
        </button>
        {value && (
          <button type="button" onClick={() => onChange(null)} disabled={disabled} className={BTN_TEXT}>
            Remove
          </button>
        )}
      </span>
    </div>
  )
}

function FollowUpRow({
  value,
  droppedPast,
  today,
  onChange,
  disabled,
}: {
  value: { what: string; date: string } | null
  droppedPast: boolean
  today: string
  onChange: (next: { what: string; date: string } | null) => void
  disabled: boolean
}) {
  const [editing, setEditing] = React.useState(false)
  const [what, setWhat] = React.useState("")
  const [date, setDate] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const id = React.useId()
  const max = addDays(today, FOLLOW_UP_MAX_DAYS_AHEAD)

  function start() {
    setWhat(value?.what ?? "")
    setDate(value?.date ?? "")
    setError(null)
    setEditing(true)
  }
  function commit() {
    const text = what.trim()
    if (text === "") return setError("Say what the follow-up is.")
    if (date < today || date > max) return setError("Choose a date from today on.")
    onChange({ what: text.slice(0, MAX_FOLLOW_UP_WHAT_CHARS), date })
    setEditing(false)
  }

  if (editing) {
    return (
      // noValidate: the date box keeps min/max for its picker, but the browser's own check would stop the
      // submit before ours runs and show its tooltip instead of the message beside the field.
      <form
        noValidate
        className="flex flex-col gap-3 py-2"
        onSubmit={(e) => {
          e.preventDefault()
          commit()
        }}
      >
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-what`} className={ROW_LABEL}>
            Follow-up: what
          </label>
          <input id={`${id}-what`} type="text" maxLength={MAX_FOLLOW_UP_WHAT_CHARS} value={what} onChange={(e) => setWhat(e.target.value)} className={INPUT} autoFocus />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-date`} className={ROW_LABEL}>
            Follow-up: date
          </label>
          <input id={`${id}-date`} type="date" min={today} max={max} value={date} onChange={(e) => setDate(e.target.value)} className={`${INPUT} tabular-nums`} />
        </div>
        {error && (
          <p role="alert" className="m-0 text-base text-red">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <button type="submit" className={BTN_TEXT}>
            Save
          </button>
          <button type="button" onClick={() => setEditing(false)} className={BTN_TEXT}>
            Cancel
          </button>
        </div>
      </form>
    )
  }
  return (
    <div className={ROW} data-testid="card-follow-up">
      <span className={ROW_LABEL}>Follow-up</span>
      <span className="min-w-0 break-words text-ink" data-testid="card-follow-up-text">
        {value ? `${value.what} on ${monthDay(value.date)}` : <span className="text-ink-2">None</span>}
        {!value && droppedPast && <span className="block text-sm text-ink-2">That date had passed.</span>}
      </span>
      <span className="flex items-center">
        <button type="button" onClick={start} disabled={disabled} className={BTN_TEXT}>
          {value ? "Change" : "Add"}
        </button>
        {value && (
          <button type="button" onClick={() => onChange(null)} disabled={disabled} className={BTN_TEXT}>
            Remove
          </button>
        )}
      </span>
    </div>
  )
}
