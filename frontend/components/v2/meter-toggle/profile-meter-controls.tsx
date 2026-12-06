"use client"

import * as React from "react"

import type { MeterChoiceView } from "@/app/actions/donor-profile"
import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { MeterChoiceDialog } from "@/components/v2/meter-toggle/meter-choice-dialog"
import { TrackSwitch } from "@/components/v2/meter-toggle/track-switch"
import { noMeterLine, showsSwitches } from "@/lib/meter-toggle/rules"

interface ProfileMeterControlsProps {
  choice: MeterChoiceView | null
  donorId: string
  firstName: string
  /** Reloads the profile quietly. */
  onChanged: () => void
}

/**
 * The profile's part of "who has a meter": the "Track with a meter" switch
 * (only when the organisation chooses who has one), the quiet line when this
 * person has none, and the "Who has a meter" window. Renders nothing when
 * the meter is off for the organisation or choosing is not set up.
 */
export function ProfileMeterControls({ choice, donorId, firstName, onChanged }: ProfileMeterControlsProps) {
  const [windowOpen, setWindowOpen] = React.useState(false)
  // The switch's value until the reload brings the saved one back, so it never flickers.
  const [override, setOverride] = React.useState<{ value: boolean; base: boolean } | null>(null)

  if (!choice?.available) return null
  const switches = showsSwitches(choice.mode)
  const showLink = switches || choice.canEditMode
  if (!showLink) return null

  const on = override && override.base === choice.hasMeter ? override.value : choice.hasMeter

  return (
    <div data-testid="meter-controls" className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        {switches ? (
          <TrackSwitch
            donorId={donorId}
            on={on}
            firstName={firstName}
            onChanged={(next) => {
              setOverride({ value: next, base: choice.hasMeter })
              onChanged()
            }}
          />
        ) : (
          <span />
        )}
        {showLink && (
          <button
            type="button"
            data-testid="meter-choice-open"
            className={BTN_TEXT}
            onClick={() => setWindowOpen(true)}
          >
            Who has a meter
          </button>
        )}
      </div>
      {switches && !on && (
        <p data-testid="meter-off-line" className="m-0 text-base leading-6 text-ink-2">
          {noMeterLine(firstName)}
        </p>
      )}
      {switches && choice.switchedLine && <p className="m-0 text-sm leading-5 text-ink-3">{choice.switchedLine}</p>}
      <MeterChoiceDialog
        open={windowOpen}
        onOpenChange={setWindowOpen}
        mode={choice.mode}
        canEdit={choice.canEditMode}
        onSaved={onChanged}
      />
    </div>
  )
}
