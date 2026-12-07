"use client"

import * as React from "react"

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { NO_OWNER, ownerOptions, type Teammate } from "@/lib/tasks/owners"
import { cn } from "@/lib/utils"

// Same look as the text fields beside it in the task windows (see add-task-dialog.tsx).
const TRIGGER =
  "h-11 w-full rounded-xl border border-border-strong bg-background px-3 text-base text-ink shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo focus-visible:ring-0 data-[size=default]:h-11"

interface OwnerSelectProps {
  /** Used for the trigger's id and the error's id, so two pickers on a page do not clash. */
  id: string
  team: readonly Teammate[]
  userId: string
  /** The picker's value: a user id, or NO_OWNER. */
  value: string
  onChange: (value: string) => void
  error?: string
}

/** "Who will do it": Me, the other teammates, then "No one yet". */
export const OwnerSelect = React.forwardRef<HTMLButtonElement, OwnerSelectProps>(function OwnerSelect(
  { id, team, userId, value, onChange, error },
  ref
) {
  const errorId = `${id}-error`
  const listed = ownerOptions(team, userId)
  // An owner who is no longer in the team list still has to show as the current choice.
  const options =
    value && value !== NO_OWNER && !listed.some((o) => o.value === value)
      ? [...listed, { value, label: "Someone who left the team" }]
      : listed
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-semibold text-ink">
        Who will do it
      </label>
      <Select value={value || NO_OWNER} onValueChange={onChange}>
        <SelectTrigger
          ref={ref}
          id={id}
          data-testid="task-owner"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={cn(TRIGGER, "cursor-pointer")}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem
              key={o.value}
              value={o.value}
              data-testid="task-owner-option"
              data-value={o.value}
              className="min-h-11 cursor-pointer text-base text-ink"
            >
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error && (
        <p id={errorId} role="alert" className="m-0 text-base text-red">
          {error}
        </p>
      )}
    </div>
  )
})
