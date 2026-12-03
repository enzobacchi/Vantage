"use client"

import * as React from "react"
import { toast } from "sonner"

import { updateMeterCapacity } from "@/app/actions/meter"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"

// The limits the server enforces (setMeterCapacity in lib/meter/service.ts, which is a
// server module, so the numbers are repeated here rather than imported).
const MIN = 5
const MAX = 2000
const LIMIT_MESSAGE = `Capacity must be a whole number between ${MIN} and ${MAX}.`

const INPUT =
  "h-11 w-full rounded-xl border border-border-strong bg-background px-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"

interface CapacityDialogProps {
  donorId: string
  donorName: string
  capacity: number
  suggestedCapacity: number
  capacitySource: "suggested" | "manual"
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}

export function CapacityDialog(props: CapacityDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">Change what full means</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            {props.capacitySource === "manual"
              ? "This size was set by hand."
              : "This size is suggested from giving history."}
          </DialogDescription>
        </DialogHeader>
        <CapacityForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

function CapacityForm({ donorId, donorName, capacity, suggestedCapacity, onOpenChange, onSaved }: CapacityDialogProps) {
  const [value, setValue] = React.useState(String(capacity))
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = value.trim()
    const n = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN
    if (!Number.isInteger(n) || n < MIN || n > MAX) {
      setError(LIMIT_MESSAGE)
      inputRef.current?.focus()
      return
    }
    setError(null)
    setSaving(true)
    try {
      const result = await updateMeterCapacity(donorId, n)
      if (!result.ok) {
        setError(result.error)
        inputRef.current?.focus()
        return
      }
      toast.success("Saved")
      onOpenChange(false)
      onSaved()
    } catch {
      setError("Couldn't save that. Try again.")
    } finally {
      setSaving(false)
    }
  }

  const differs = value.trim() !== String(suggestedCapacity)

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor="capacity-points" className="font-semibold text-ink">
          Points for a full meter
        </label>
        <input
          ref={inputRef}
          id="capacity-points"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "capacity-error capacity-help" : "capacity-help"}
          className={`${INPUT} tabular-nums`}
        />
        <div id="capacity-help" className="flex flex-wrap items-center gap-x-2">
          <p className="m-0 text-base text-ink-2 tabular-nums">
            Suggested from {donorName}&apos;s giving: {suggestedCapacity}.
          </p>
          {differs && (
            <button
              type="button"
              className={BTN_TEXT}
              onClick={() => {
                setValue(String(suggestedCapacity))
                setError(null)
              }}
            >
              Use suggested ({suggestedCapacity})
            </button>
          )}
        </div>
        {error && (
          <p id="capacity-error" role="alert" className="m-0 text-base text-red">
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={() => onOpenChange(false)} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className={BTN_SECONDARY} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  )
}
