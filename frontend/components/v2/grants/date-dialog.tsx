"use client"

import * as React from "react"
import { toast } from "sonner"

import { changeDueDateV2 } from "@/app/actions/grants"
import { Field, INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { FieldError, GrantsDialog, focusSoon, refusalMessage } from "@/components/v2/grants/shared"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import type { DueItem } from "@/lib/grants/types"
import { MESSAGES, isIsoDate } from "@/lib/grants/validate"

interface DateDialogProps {
  open: boolean
  item: DueItem
  onClose: () => void
  onSaved: () => void
}

/** Move one unsent deadline to another day. */
export function DateDialog(props: DateDialogProps) {
  return (
    <GrantsDialog
      open={props.open}
      onClose={props.onClose}
      title="Change the date"
      description={`The day ${props.item.title} is due.`}
      testId="date-dialog"
    >
      <DateForm {...props} />
    </GrantsDialog>
  )
}

function DateForm({ item, onClose, onSaved }: DateDialogProps) {
  const [dueOn, setDueOn] = React.useState(item.dueOn)
  const [error, setError] = React.useState<string | null>(null)
  const [formError, setFormError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const formErrorRef = React.useRef<HTMLParagraphElement>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    if (!isIsoDate(dueOn)) {
      setError(MESSAGES.date)
      focusSoon("dueOn", formErrorRef)
      return
    }
    setError(null)
    setSaving(true)
    try {
      const result = await changeDueDateV2({ itemId: item.id, dueOn })
      if (result.ok) {
        toast.success("Saved")
        onSaved()
        return
      }
      setFormError(refusalMessage(result.reason))
      focusSoon(null, formErrorRef)
    } catch {
      setFormError(MESSAGES.saveFailed)
      focusSoon(null, formErrorRef)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p className="m-0 text-ink-2">{item.title}</p>
      {formError && (
        <p ref={formErrorRef} tabIndex={-1} role="alert" className="m-0 text-base text-red outline-none">
          {formError}
        </p>
      )}
      <Field id="dueOn" label="Due on">
        <input
          id="dueOn"
          type="date"
          value={dueOn}
          onChange={(e) => setDueOn(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "dueOn-error" : undefined}
          className={`${INPUT} tabular-nums`}
        />
        <FieldError field="dueOn" message={error ?? undefined} />
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className={BTN_SECONDARY} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  )
}
