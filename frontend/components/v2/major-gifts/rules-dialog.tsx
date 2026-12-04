"use client"

import * as React from "react"

import { saveMajorGiftRulesV2 } from "@/app/actions/major-gifts"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import { RadioList } from "@/components/v2/donors/bulk-dialogs"
import { Field, INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { BTN_PRIMARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { parseMoney } from "@/components/v2/major-gifts/ask-dialog"
import { useReturnFocus } from "@/components/v2/return-focus"
import { MAX_AMOUNT } from "@/lib/major-gifts/rules"
import type { AmountMeasure, MajorGiftRules } from "@/lib/major-gifts/types"

interface RulesDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rules: MajorGiftRules
  canEdit: boolean
  /** With the touchpoint meter off, "People you're working" means an open ask only. */
  meterOn: boolean
  onSaved: (rules: MajorGiftRules) => void
}

const MEASURES: Array<{ value: AmountMeasure; label: string }> = [
  { value: "fiscal_year", label: "In one fiscal year" },
  { value: "lifetime", label: "In their lifetime" },
  { value: "single_gift", label: "In a single gift" },
]

export function RulesDialog(props: RulesDialogProps) {
  const returnFocus = useReturnFocus()
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent {...returnFocus} data-testid="mg-rules-dialog" className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">Who&apos;s on this list</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            A person who meets more than one is listed once.
          </DialogDescription>
        </DialogHeader>
        {props.open && <RulesForm {...props} />}
      </DialogContent>
    </Dialog>
  )
}

function SwitchRow({
  id,
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  id: string
  label: string
  help: string
  checked: boolean
  disabled: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <div className="flex min-h-11 items-start justify-between gap-4 py-1">
      <div className="flex min-w-0 flex-col">
        <label htmlFor={id} className="font-semibold text-ink">
          {label}
        </label>
        <p id={`${id}-help`} className="m-0 text-sm/5 text-ink-2">
          {help}
        </p>
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} aria-describedby={`${id}-help`} className="mt-1" />
    </div>
  )
}

function RulesForm({ onOpenChange, rules, canEdit, meterOn, onSaved }: RulesDialogProps) {
  const [working, setWorking] = React.useState(rules.includeWorking)
  const [assigned, setAssigned] = React.useState(rules.includeAssigned)
  const [overAmount, setOverAmount] = React.useState(rules.includeAmount)
  const [amountText, setAmountText] = React.useState(rules.amount === null ? "" : String(rules.amount))
  const [measure, setMeasure] = React.useState<AmountMeasure>(rules.amountMeasure)
  const [amountError, setAmountError] = React.useState<string | null>(null)
  const [formError, setFormError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const amountRef = React.useRef<HTMLInputElement>(null)
  const errorRef = React.useRef<HTMLParagraphElement>(null)

  const parsed = parseMoney(amountText)
  const amountValue = parsed !== null && parsed > 0 ? parsed : null
  const changed =
    working !== rules.includeWorking ||
    assigned !== rules.includeAssigned ||
    overAmount !== rules.includeAmount ||
    measure !== rules.amountMeasure ||
    (overAmount ? amountValue !== rules.amount : false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!canEdit) return
    setFormError(null)
    if (overAmount && (amountValue === null || amountValue > MAX_AMOUNT)) {
      setAmountError(amountValue === null ? "Enter an amount more than zero." : "That amount is too large.")
      requestAnimationFrame(() => amountRef.current?.focus())
      return
    }
    setAmountError(null)
    const next: MajorGiftRules = {
      includeWorking: working,
      includeAssigned: assigned,
      includeAmount: overAmount,
      amount: amountValue !== null && amountValue <= MAX_AMOUNT ? amountValue : null,
      amountMeasure: measure,
    }
    setSaving(true)
    try {
      const res = await saveMajorGiftRulesV2(next)
      if (res.ok) {
        onSaved(res.rules)
        onOpenChange(false)
      } else {
        setFormError(
          res.reason === "forbidden" ? "Only an owner or admin can change this." : "Couldn't save that. Try again."
        )
        requestAnimationFrame(() => errorRef.current?.focus())
      }
    } catch {
      setFormError("Couldn't save that. Try again.")
      requestAnimationFrame(() => errorRef.current?.focus())
    } finally {
      setSaving(false)
    }
  }

  const locked = !canEdit || saving

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {!canEdit && <p className="m-0 text-base text-ink-2">Only an owner or admin can change this.</p>}
      {formError && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="m-0 text-base text-red outline-none">
          {formError}
        </p>
      )}

      <SwitchRow
        id="mg-rule-working"
        label="People you're working"
        help={
          meterOn
            ? "People whose meter is at least two thirds full, who have an open ask, or whose meter size someone set."
            : "People who have an open ask."
        }
        checked={working}
        disabled={locked}
        onChange={setWorking}
      />
      <SwitchRow
        id="mg-rule-assigned"
        label="People someone looks after"
        help="Anyone assigned to a team member."
        checked={assigned}
        disabled={locked}
        onChange={setAssigned}
      />
      <SwitchRow
        id="mg-rule-amount"
        label="Givers over an amount"
        help="Anyone who has given at least the amount you set."
        checked={overAmount}
        disabled={locked}
        onChange={setOverAmount}
      />

      {overAmount && (
        <div className="flex flex-col gap-4 border-l-2 border-border pl-4">
          <Field id="mg-rule-amount-value" label="Amount">
            <input
              ref={amountRef}
              id="mg-rule-amount-value"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="10,000"
              value={amountText}
              disabled={locked}
              onChange={(e) => setAmountText(e.target.value)}
              aria-invalid={amountError ? true : undefined}
              aria-describedby={amountError ? "mg-rule-amount-error" : undefined}
              className={`${INPUT} tabular-nums`}
            />
            {amountError && (
              <p id="mg-rule-amount-error" role="alert" className="m-0 text-base text-red">
                {amountError}
              </p>
            )}
          </Field>
          <div className="flex flex-col gap-1">
            <span className="font-semibold text-ink">Measured</span>
            <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0 disabled:opacity-60">
              <RadioList
                legend="Measured"
                name="mg-rule-measure"
                options={MEASURES}
                value={measure}
                onChange={(v) => setMeasure(v as AmountMeasure)}
              />
            </fieldset>
          </div>
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={() => onOpenChange(false)} disabled={saving}>
          {canEdit ? "Cancel" : "Close"}
        </button>
        {canEdit && (
          <button type="submit" data-testid="mg-rules-save" className={BTN_PRIMARY} disabled={saving || !changed}>
            {saving ? "Saving…" : "Save"}
          </button>
        )}
      </div>
    </form>
  )
}
