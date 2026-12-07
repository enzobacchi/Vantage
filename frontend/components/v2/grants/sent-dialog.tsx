"use client"

import * as React from "react"
import { toast } from "sonner"

import { changeSentV2, markSentV2 } from "@/app/actions/grants"
import { Field, INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { FieldError, GrantsDialog, focusSoon, refusalMessage } from "@/components/v2/grants/shared"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import type { DueItem, GrantKind } from "@/lib/grants/types"
import { MESSAGES, parseSentForm, type SentFieldName } from "@/lib/grants/validate"

interface SentDialogProps {
  open: boolean
  /** "mark" asks before marking a deadline as sent; "change" edits one already sent. */
  mode: "mark" | "change"
  item: DueItem
  kind: GrantKind
  today: string
  timeZone: string
  /** Called after a mark with the stored instant (so the card can offer Undo), and after a change. */
  onDone: (result: { itemId: string; at: string; mode: "mark" | "change" }) => void
  onClose: () => void
}

const FIELDS: SentFieldName[] = ["sentOn", "amountClaimed"]

export function SentDialog(props: SentDialogProps) {
  const change = props.mode === "change"
  return (
    <GrantsDialog
      open={props.open}
      onClose={props.onClose}
      title={change ? "Change the sent date or amount" : "Mark as sent"}
      description={`When ${props.item.title} went out.`}
      testId="sent-dialog"
    >
      <SentForm {...props} />
    </GrantsDialog>
  )
}

function SentForm({ mode, item, kind, today, timeZone, onDone, onClose }: SentDialogProps) {
  const change = mode === "change"
  const [sentOn, setSentOn] = React.useState(change && item.sentOn ? item.sentOn : today)
  const [claimed, setClaimed] = React.useState(change && item.amountClaimed !== null ? String(item.amountClaimed) : "")
  const [errors, setErrors] = React.useState<Partial<Record<SentFieldName, string>>>({})
  const [formError, setFormError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const formErrorRef = React.useRef<HTMLParagraphElement>(null)
  // An award has no claim to state; its amount is left as it was.
  const askClaimed = kind === "reimbursement"

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    const parsed = parseSentForm({ sentOn, amountClaimed: askClaimed ? claimed : "" }, today)
    if (!parsed.ok) {
      setErrors(parsed.errors)
      const first = FIELDS.find((f) => parsed.errors[f])
      focusSoon(first ? `sent-${first}` : null, formErrorRef)
      return
    }
    setErrors({})
    setSaving(true)
    try {
      const value = parsed.value
      if (change) {
        const amountClaimed = askClaimed ? value.amountClaimed : item.amountClaimed
        const result = await changeSentV2({ itemId: item.id, sentOn: value.sentOn, amountClaimed, timeZone })
        if (result.ok) {
          toast.success("Saved")
          onDone({ itemId: item.id, at: result.at, mode })
          return
        }
        setFormError(refusalMessage(result.reason))
      } else {
        const result = await markSentV2({
          itemId: item.id,
          sentOn: value.sentOn,
          amountClaimed: value.amountClaimed,
          timeZone,
        })
        if (result.ok) {
          onDone({ itemId: item.id, at: result.at, mode })
          return
        }
        setFormError(refusalMessage(result.reason))
      }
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
      <Field id="sent-sentOn" label="Sent on">
        <input
          id="sent-sentOn"
          type="date"
          max={today}
          value={sentOn}
          onChange={(e) => setSentOn(e.target.value)}
          aria-invalid={errors.sentOn ? true : undefined}
          aria-describedby={errors.sentOn ? "sentOn-error" : undefined}
          className={`${INPUT} tabular-nums`}
        />
        <FieldError field="sentOn" message={errors.sentOn} />
      </Field>
      {askClaimed && (
        <Field id="sent-amountClaimed" label="Amount claimed">
          <div className="relative">
            <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-2">
              $
            </span>
            <input
              id="sent-amountClaimed"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={claimed}
              onChange={(e) => setClaimed(e.target.value)}
              aria-invalid={errors.amountClaimed ? true : undefined}
              aria-describedby={errors.amountClaimed ? "amountClaimed-error" : undefined}
              className={`${INPUT} pl-7 tabular-nums`}
            />
          </div>
          <FieldError field="amountClaimed" message={errors.amountClaimed} />
        </Field>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className={BTN_SECONDARY} disabled={saving}>
          {saving ? "Saving…" : change ? "Save" : "Mark as sent"}
        </button>
      </div>
    </form>
  )
}
