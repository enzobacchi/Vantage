"use client"

import * as React from "react"
import { toast } from "sonner"

import { changePaymentV2, recordPaymentV2 } from "@/app/actions/grants"
import { Field, INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { FieldError, GrantsDialog, focusSoon, refusalMessage } from "@/components/v2/grants/shared"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import type { GrantView, Payment } from "@/lib/grants/types"
import { MESSAGES, parsePaymentForm, type PaymentFieldName } from "@/lib/grants/validate"

interface PaymentDialogProps {
  open: boolean
  view: GrantView
  /** Null records a new payment. */
  payment: Payment | null
  today: string
  timeZone: string
  onClose: () => void
  onSaved: () => void
}

const FIELDS: PaymentFieldName[] = ["amount", "receivedOn", "dueItemId", "note"]
const INPUT_ID: Record<PaymentFieldName, string> = {
  amount: "payment-amount",
  receivedOn: "payment-receivedOn",
  dueItemId: "payment-dueItemId",
  note: "payment-note",
}

export function PaymentDialog(props: PaymentDialogProps) {
  return (
    <GrantsDialog
      open={props.open}
      onClose={props.onClose}
      title={props.payment ? "Change this payment" : "Record a payment"}
      description={`Money received on the ${props.view.grant.funderName} grant.`}
      testId="payment-dialog"
    >
      <PaymentForm {...props} />
    </GrantsDialog>
  )
}

function PaymentForm({ view, payment, today, timeZone, onClose, onSaved }: PaymentDialogProps) {
  const [amount, setAmount] = React.useState(payment ? String(payment.amount) : "")
  const [receivedOn, setReceivedOn] = React.useState(payment ? payment.receivedOn : today)
  const [dueItemId, setDueItemId] = React.useState(payment?.dueItemId ?? "")
  const [note, setNote] = React.useState(payment?.note ?? "")
  const [errors, setErrors] = React.useState<Partial<Record<PaymentFieldName, string>>>({})
  const [formError, setFormError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const formErrorRef = React.useRef<HTMLParagraphElement>(null)

  // This grant's sent deadlines, newest first.
  const sent = React.useMemo(
    () =>
      view.items
        .filter((i) => i.sentAt !== null)
        .sort((a, b) => (b.sentAt ?? "").localeCompare(a.sentAt ?? "") || b.dueOn.localeCompare(a.dueOn)),
    [view.items]
  )

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    const parsed = parsePaymentForm({ amount, receivedOn, dueItemId, note }, today)
    if (!parsed.ok) {
      setErrors(parsed.errors)
      const first = FIELDS.find((f) => parsed.errors[f])
      focusSoon(first ? INPUT_ID[first] : null, formErrorRef)
      return
    }
    setErrors({})
    setSaving(true)
    try {
      const result = payment
        ? await changePaymentV2({ ...parsed.value, paymentId: payment.id, timeZone })
        : await recordPaymentV2({ ...parsed.value, grantId: view.grant.id, timeZone })
      if (result.ok) {
        toast.success(payment ? "Payment saved" : "Payment recorded")
        onSaved()
        return
      }
      if (result.reason === "item_not_found") {
        setErrors({ dueItemId: "That deadline is no longer marked as sent. Choose another." })
        focusSoon(INPUT_ID.dueItemId, formErrorRef)
      } else {
        setFormError(refusalMessage(result.reason))
        focusSoon(null, formErrorRef)
      }
    } catch {
      setFormError(MESSAGES.saveFailed)
      focusSoon(null, formErrorRef)
    } finally {
      setSaving(false)
    }
  }

  const describe = (f: PaymentFieldName) => (errors[f] ? `${f}-error` : undefined)

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {formError && (
        <p ref={formErrorRef} tabIndex={-1} role="alert" className="m-0 text-base text-red outline-none">
          {formError}
        </p>
      )}
      <Field id="payment-amount" label="Amount">
        <div className="relative">
          <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-2">
            $
          </span>
          <input
            id="payment-amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-required="true"
            aria-invalid={errors.amount ? true : undefined}
            aria-describedby={describe("amount")}
            className={`${INPUT} pl-7 tabular-nums`}
          />
        </div>
        <FieldError field="amount" message={errors.amount} />
      </Field>
      <Field id="payment-receivedOn" label="Received on">
        <input
          id="payment-receivedOn"
          type="date"
          max={today}
          value={receivedOn}
          onChange={(e) => setReceivedOn(e.target.value)}
          aria-required="true"
          aria-invalid={errors.receivedOn ? true : undefined}
          aria-describedby={describe("receivedOn")}
          className={`${INPUT} tabular-nums`}
        />
        <FieldError field="receivedOn" message={errors.receivedOn} />
      </Field>
      <Field id="payment-dueItemId" label="What it pays for">
        <select
          id="payment-dueItemId"
          value={dueItemId}
          onChange={(e) => setDueItemId(e.target.value)}
          aria-invalid={errors.dueItemId ? true : undefined}
          aria-describedby={describe("dueItemId")}
          className={`${INPUT} cursor-pointer`}
        >
          <option value="">Nothing in particular</option>
          {sent.map((i) => (
            <option key={i.id} value={i.id}>
              {i.title}
            </option>
          ))}
        </select>
        <FieldError field="dueItemId" message={errors.dueItemId} />
      </Field>
      <Field id="payment-note" label="Note">
        <textarea
          id="payment-note"
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-invalid={errors.note ? true : undefined}
          aria-describedby={describe("note")}
          className={`${INPUT} h-auto py-2`}
        />
        <FieldError field="note" message={errors.note} />
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className={BTN_SECONDARY} disabled={saving}>
          {saving ? "Saving…" : payment ? "Save" : "Record payment"}
        </button>
      </div>
    </form>
  )
}
