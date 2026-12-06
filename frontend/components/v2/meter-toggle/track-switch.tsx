"use client"

import * as React from "react"
import { toast } from "sonner"

import { setDonorMetersV2 } from "@/app/actions/meter-toggle"
import { Switch } from "@/components/ui/switch"
import { switchedToast } from "@/lib/meter-toggle/rules"

interface TrackSwitchProps {
  donorId: string
  on: boolean
  firstName: string
  onChanged: (on: boolean) => void
}

/** One person's meter, on or off. Moves at once; goes back if it didn't save. */
export function TrackSwitch({ donorId, on, firstName, onChanged }: TrackSwitchProps) {
  const id = React.useId()
  // The value shown while a change is saving; otherwise the saved one.
  const [pending, setPending] = React.useState<boolean | null>(null)
  const [saving, setSaving] = React.useState(false)
  const value = pending ?? on

  async function change(next: boolean) {
    // Ignored rather than disabled while saving, so keyboard focus stays on the switch.
    if (saving) return
    setPending(next)
    setSaving(true)
    try {
      const res = await setDonorMetersV2({ donorIds: [donorId], on: next })
      if (!res.ok) throw new Error(res.error)
      toast.success(switchedToast(next, firstName))
      onChanged(next)
    } catch {
      toast.error("Couldn't change the meter. Try again.")
    } finally {
      setPending(null)
      setSaving(false)
    }
  }

  return (
    <div className="flex min-h-11 items-center gap-3">
      <label htmlFor={id} className="cursor-pointer font-semibold text-ink">
        Track with a meter
      </label>
      <Switch
        id={id}
        data-testid="meter-track-switch"
        checked={value}
        aria-disabled={saving || undefined}
        aria-busy={saving || undefined}
        onCheckedChange={change}
      />
    </div>
  )
}
