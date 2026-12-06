"use client"

import * as React from "react"

import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { ScoutLine } from "@/components/v2/scout-line"
import { TITLES } from "@/lib/capture/name-words"
import { cantFindLine, moreMatchesLine } from "@/lib/capture/scout"
import { candidateReason } from "@/lib/capture/resolve"
import type { CapturePerson, DueCheckIn } from "@/lib/capture/types"

import { PersonSearch } from "./person-search"

const SOMEONE_ELSE = "__someone_else__"

/** The first word that could be a name: "the Smiths" gives "Smiths", "Dr. Ruth Lee" gives "Ruth". */
export function firstWord(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const skip = (w: string) => {
    const bare = w.toLowerCase().replace(/\.$/, "")
    return bare === "the" || TITLES.has(bare)
  }
  return words.find((w) => !skip(w)) ?? words[0] ?? ""
}

interface WhichPersonProps {
  /** The words typed in the note, for the heading ("Which Ruth?"). */
  typed: string
  /** Everyone the words could be, most recent touchpoint first. May be empty (a person is being changed). */
  candidateIds: string[]
  /** How many people the words matched in all; more than `candidateIds` when the list was cut short. */
  matchCount: number
  /** The person the card has now, when the list was reopened. */
  currentId: string | null
  people: Record<string, CapturePerson>
  dueCheckIns: Record<string, DueCheckIn[]>
  today: string
  /** Resolves false when the person could not be loaded. */
  onChoose: (personId: string) => Promise<boolean>
  /** Offered when the card already has a person: go back to them. */
  onKeep?: () => void
  idPrefix: string
}

/** "Which Ruth?": a radio list of the people the words could be, ending in "Someone else". */
export function WhichPerson({
  typed,
  candidateIds,
  matchCount,
  currentId,
  people,
  dueCheckIns,
  today,
  onChoose,
  onKeep,
  idPrefix,
}: WhichPersonProps) {
  const [elsewhere, setElsewhere] = React.useState(candidateIds.length === 0)
  const word = firstWord(typed)
  const headingId = `${idPrefix}-which`
  const known = candidateIds.filter((id) => people[id])
  const keepName = currentId ? people[currentId]?.name : undefined
  const more = known.length > 0 ? moreMatchesLine(word, known.length, Math.max(matchCount, known.length)) : null
  const moreId = `${idPrefix}-more`

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="which-person">
      <h3 id={headingId} className="m-0 text-base leading-6 font-semibold text-ink">
        {known.length > 0 ? `Which ${word}?` : "Who is this about?"}
      </h3>

      {more && (
        <p id={moreId} className="m-0 text-sm text-ink-2" data-testid="which-more">
          {more}
        </p>
      )}

      {known.length > 0 && (
        <div
          role="radiogroup"
          aria-labelledby={headingId}
          aria-describedby={more ? moreId : undefined}
          className="flex flex-col gap-2"
        >
          {known.map((id) => {
            const person = people[id]
            return (
              <label
                key={id}
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border px-3 py-2 hover:bg-surface-2 has-[:checked]:border-indigo has-[:checked]:bg-indigo-soft has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo"
              >
                <input
                  type="radio"
                  name={`${idPrefix}-person`}
                  value={id}
                  checked={!elsewhere && currentId === id}
                  onChange={() => {
                    setElsewhere(false)
                    void onChoose(id)
                  }}
                  className="mt-1.5 size-4 shrink-0 accent-indigo"
                />
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold break-words text-ink">{person.name}</span>
                  <span className="text-sm break-words text-ink-2">{candidateReason(person, dueCheckIns[id] ?? [], today)}</span>
                </span>
              </label>
            )
          })}
          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border px-3 py-2 hover:bg-surface-2 has-[:checked]:border-indigo has-[:checked]:bg-indigo-soft has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo">
            <input
              type="radio"
              name={`${idPrefix}-person`}
              value={SOMEONE_ELSE}
              checked={elsewhere}
              onChange={() => setElsewhere(true)}
              className="size-4 shrink-0 accent-indigo"
            />
            <span className="font-semibold text-ink">Someone else</span>
          </label>
        </div>
      )}

      {elsewhere && <PersonSearch idPrefix={idPrefix} onPick={onChoose} />}

      {onKeep && keepName && (
        <div>
          <button type="button" onClick={onKeep} className={BTN_TEXT}>
            Keep {keepName}
          </button>
        </div>
      )}
    </div>
  )
}

interface MissingPersonProps {
  typed: string
  onChoose: (personId: string) => Promise<boolean>
  idPrefix: string
}

/** "I can't find Bob." in Scout's voice, then the person search. */
export function MissingPerson({ typed, onChoose, idPrefix }: MissingPersonProps) {
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="missing-person">
      <ScoutLine dot size="line" className="max-w-none">
        {cantFindLine(typed)}
      </ScoutLine>
      <PersonSearch idPrefix={idPrefix} onPick={onChoose} />
    </div>
  )
}
