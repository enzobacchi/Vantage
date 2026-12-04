"use client"

import type { OwnerOption } from "@/lib/major-gifts/types"

const PILL =
  "relative inline-flex min-h-11 cursor-pointer items-center rounded-full border-[1.5px] px-4 text-[15px] font-semibold transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"
const OFF = "border-border-strong bg-background text-ink hover:bg-surface-2"
const ON = "border-indigo bg-indigo-soft text-indigo-text"

export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] || name
}

interface OwnerPillsProps {
  team: readonly OwnerOption[]
  viewerId: string
  /** The team member whose pill is on; null is Everyone. */
  value: string | null
  onChange: (owner: string | null) => void
}

/** "Whose relationships": one pill is on at a time and it narrows the whole page. */
export function OwnerPills({ team, viewerId, value, onChange }: OwnerPillsProps) {
  return (
    <div role="group" aria-label="Whose relationships" data-testid="mg-owner-pills" className="flex flex-wrap gap-2">
      <button
        type="button"
        aria-pressed={value === null}
        onClick={() => onChange(null)}
        className={`${PILL} ${value === null ? ON : OFF}`}
      >
        Everyone
      </button>
      {team.map((m) => (
        <button
          key={m.userId}
          type="button"
          aria-pressed={value === m.userId}
          onClick={() => onChange(m.userId)}
          className={`${PILL} ${value === m.userId ? ON : OFF}`}
        >
          {m.userId === viewerId ? "You" : firstNameOf(m.name)}
        </button>
      ))}
    </div>
  )
}
