"use client"

import * as React from "react"

import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { saveButtonLabel } from "@/lib/capture/scout"

interface CaptureActionsProps {
  /** Cards that will be saved (removed cards are not counted). */
  count: number
  /** Why Save is off, or null when it is on. */
  blockedReason: string | null
  saving: boolean
  onSave: () => void
  onChangeSomething: () => void
  onDiscard: () => void
}

/** Save (the one filled button once cards exist), Change something, Discard. Stacks below 768px, Save first. */
export function CaptureActions({ count, blockedReason, saving, onSave, onChangeSomething, onDiscard }: CaptureActionsProps) {
  const reasonId = React.useId()
  const disabled = saving || count === 0 || blockedReason !== null
  return (
    <div
      data-testid="capture-actions"
      className="flex shrink-0 flex-col gap-3 border-t border-border bg-background px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom),var(--phone-home-indicator,0px))] md:flex-row md:flex-wrap md:items-center"
    >
      <div className="flex min-w-0 flex-col gap-2 md:flex-row md:items-center md:gap-3">
        <button
          type="button"
          data-testid="capture-save"
          onClick={onSave}
          disabled={disabled}
          aria-describedby={blockedReason ? reasonId : undefined}
          className={`${BTN_PRIMARY} h-12 w-full md:w-auto`}
        >
          {saving ? "Saving…" : saveButtonLabel(Math.max(count, 1))}
        </button>
        {blockedReason && (
          <p id={reasonId} data-testid="capture-blocked" className="m-0 text-base text-ink-2">
            {blockedReason}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2 md:ml-auto md:flex-row md:items-center">
        <button type="button" onClick={onChangeSomething} disabled={saving} className={`${BTN_SECONDARY} w-full md:w-auto`}>
          Change something
        </button>
        <button type="button" onClick={onDiscard} disabled={saving} className={`${BTN_TEXT} w-full md:w-auto`}>
          Discard
        </button>
      </div>
    </div>
  )
}
