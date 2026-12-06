"use client"

import * as React from "react"
import { toast } from "sonner"

import { previewMeterModeV2, setMeterModeV2 } from "@/app/actions/meter-toggle"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { RadioList } from "@/components/v2/donors/bulk-dialogs"
import { BTN_PRIMARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { useReturnFocus } from "@/components/v2/return-focus"
import {
  METER_MODES,
  MODE_HELP,
  MODE_LABEL,
  changeLine,
  currentSentence,
  savedToast,
  type MeterMode,
} from "@/lib/meter-toggle/rules"

interface MeterChoiceDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: MeterMode
  canEdit: boolean
  onSaved: (mode: MeterMode) => void
}

const OPTIONS = METER_MODES.map((m) => ({ value: m, label: MODE_LABEL[m], detail: MODE_HELP[m] }))

export function MeterChoiceDialog(props: MeterChoiceDialogProps) {
  const returnFocus = useReturnFocus()
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent {...returnFocus} data-testid="meter-choice-dialog" className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">Who has a meter</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            A meter counts touchpoints toward an ask. Touchpoints are kept for everyone either way.
          </DialogDescription>
        </DialogHeader>
        {props.open && <ChoiceBody {...props} />}
      </DialogContent>
    </Dialog>
  )
}

/** How many people would have a meter under `mode`: null while loading, "failed" if it can't be worked out. */
function useCount(mode: MeterMode, wanted: boolean): number | null | "failed" {
  const [state, setState] = React.useState<{ mode: MeterMode; count: number | "failed" } | null>(null)
  React.useEffect(() => {
    if (!wanted || mode !== "chosen") return
    let stale = false
    previewMeterModeV2(mode)
      .then((res) => {
        if (!stale) setState({ mode, count: res.ok ? res.count : "failed" })
      })
      .catch(() => {
        if (!stale) setState({ mode, count: "failed" })
      })
    return () => {
      stale = true
    }
  }, [mode, wanted])
  return state?.mode === mode ? state.count : null
}

function ChoiceBody({ onOpenChange, mode, canEdit, onSaved }: MeterChoiceDialogProps) {
  const [selected, setSelected] = React.useState<MeterMode>(mode)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const errorRef = React.useRef<HTMLParagraphElement>(null)
  const changed = selected !== mode
  const counted = useCount(canEdit ? selected : mode, canEdit ? changed : true)
  const count = counted === "failed" ? null : counted

  React.useEffect(() => {
    if (error) errorRef.current?.focus()
  }, [error])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!canEdit || !changed) return
    setError(null)
    setSaving(true)
    try {
      const res = await setMeterModeV2(selected)
      if (res.ok) {
        toast.success(savedToast(res.mode))
        onSaved(res.mode)
        onOpenChange(false)
      } else {
        setError(res.error)
      }
    } catch {
      setError("That didn't save. Try again.")
    } finally {
      setSaving(false)
    }
  }

  if (!canEdit) {
    return (
      <div className="flex flex-col gap-4">
        <p className="m-0 text-base text-ink">{currentSentence(mode, count)}</p>
        <p className="m-0 text-base text-ink-2">An owner or admin can change this.</p>
        <div className="flex justify-end">
          <button type="button" className={BTN_TEXT} onClick={() => onOpenChange(false)}>
            Close
          </button>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <fieldset disabled={saving} className="m-0 min-w-0 border-0 p-0 disabled:opacity-60">
        <RadioList
          legend="Who has a meter"
          name="meter-mode"
          options={OPTIONS}
          value={selected}
          onChange={(v) => setSelected(v as MeterMode)}
        />
      </fieldset>
      <p aria-live="polite" className="m-0 min-h-5 text-base text-ink-2">
        {!changed
          ? ""
          : counted === "failed" && selected === "chosen"
            ? "Couldn't work out who keeps a meter. You can still save."
            : changeLine(selected, count)}
      </p>
      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="m-0 text-base text-red outline-none">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={() => onOpenChange(false)} disabled={saving}>
          Cancel
        </button>
        <button type="submit" data-testid="meter-mode-save" className={BTN_PRIMARY} disabled={saving || !changed}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  )
}
