"use client"

import * as React from "react"
import { toast } from "sonner"

import { deleteGrantV2, saveGrantV2 } from "@/app/actions/grants"
import { Field, INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { FunderLink } from "@/components/v2/grants/funder-link"
import { type FormState, initialState, newRow, ruleOf } from "@/components/v2/grants/grant-form-state"
import { RadioGroup } from "@/components/v2/grants/radio-group"
import { OneOffRows } from "@/components/v2/grants/one-off-rows"
import { BTN_DANGER, FieldError, GrantsDialog, focusSoon, refusalMessage } from "@/components/v2/grants/shared"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { defaultLabel } from "@/lib/grants/progress"
import { MAX_REPEATS, planRepeats, replaceNote, ruleChanged, schedulePreview } from "@/lib/grants/schedule"
import type { GrantView } from "@/lib/grants/types"
import {
  MAX_ONE_OFFS,
  MESSAGES,
  isIsoDate,
  parseGrantForm,
  type GrantFieldName,
} from "@/lib/grants/validate"

interface GrantDialogProps {
  open: boolean
  /** Null adds a grant. */
  view: GrantView | null
  today: string
  timeZone: string
  canDelete: boolean
  onClose: () => void
  /** After a save or a delete: close, reload. */
  onDone: () => void
}

const SINGLE_FIELDS: GrantFieldName[] = [
  "funderName",
  "donorId",
  "purpose",
  "kind",
  "awardedAmount",
  "startsOn",
  "endsOn",
  "repeatCadence",
  "repeatDay",
  "repeatLabel",
]

export function GrantDialog(props: GrantDialogProps) {
  return (
    <GrantsDialog
      open={props.open}
      onClose={props.onClose}
      title={props.view ? `Change ${props.view.grant.funderName}` : "Add a grant"}
      description="The funder, the amount awarded, the period and the deadlines."
      testId="grant-dialog"
    >
      <GrantForm {...props} />
    </GrantsDialog>
  )
}

function GrantForm({ view, today, timeZone, canDelete, onClose, onDone }: GrantDialogProps) {
  const [s, setS] = React.useState<FormState>(() => initialState(view))
  const [errors, setErrors] = React.useState<Partial<Record<GrantFieldName, string>>>({})
  const [formError, setFormError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [confirmDelete, setConfirmDelete] = React.useState(false)
  const formErrorRef = React.useRef<HTMLParagraphElement>(null)

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setS((prev) => ({ ...prev, [key]: value }))
  const text = (key: "funderName" | "purpose" | "awardedAmount" | "startsOn" | "endsOn" | "repeatDay" | "note") =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(key, e.target.value)

  // "Called" follows the kind until the person types in it.
  const label = s.labelTouched ? s.repeatLabel : defaultLabel(s.kind)
  const rule = ruleOf(s, label)

  // Both are cheap (at most 120 deadlines), so they are worked out on every render.
  let preview: string | null = null
  if (rule && isIsoDate(s.startsOn) && isIsoDate(s.endsOn) && s.endsOn >= s.startsOn) {
    const planned = planRepeats(rule, s.startsOn, s.endsOn, today)
    preview = planned.length > MAX_REPEATS ? null : schedulePreview(planned, rule.cadence, today)
  }

  let replace: string | null = null
  if (view && !(s.cadence !== "" && !rule)) {
    const after = { repeat: rule, startsOn: s.startsOn, endsOn: s.endsOn === "" ? null : s.endsOn }
    replace = ruleChanged(view.grant, after) ? replaceNote(view.items) : null
  }

  function show(next: Partial<Record<GrantFieldName, string>>, form: string | null = null, oneOffIds: string[] = []) {
    setErrors(next)
    setFormError(form)
    const firstSingle = SINGLE_FIELDS.find((f) => next[f])
    const firstRow = oneOffIds.find((id) => next[id as GrantFieldName])
    const firstNote = next.note ? "grant-note" : null
    const target = firstSingle ? `grant-${firstSingle}` : (firstRow ? `grant-${firstRow}` : firstNote)
    focusSoon(target, formErrorRef)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)

    // Rows with nothing typed are left out; the errors of the rest are mapped back to the rows on screen.
    const kept = s.oneOffs
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => row.title.trim() !== "" || row.dueOn.trim() !== "" || row.paymentFollowsAmount.trim() !== "")
    const parsed = parseGrantForm(
      {
        funderName: s.funderName,
        donorId: s.linked?.id ?? "",
        purpose: s.purpose,
        kind: s.kind,
        awardedAmount: s.awardedAmount,
        startsOn: s.startsOn,
        endsOn: s.endsOn,
        repeatCadence: s.cadence,
        repeatDay: s.repeatDay,
        repeatLabel: label,
        note: s.note,
        oneOffs: kept.map(({ row }) => ({
          ...(row.id ? { id: row.id } : {}),
          title: row.title,
          dueOn: row.dueOn,
          paymentFollowsAmount: row.paymentFollowsAmount,
        })),
      },
      today
    )
    if (!parsed.ok) {
      const mapped: Partial<Record<GrantFieldName, string>> = {}
      for (const [key, message] of Object.entries(parsed.errors)) {
        const match = /^oneOffs\.(\d+)\.(.+)$/.exec(key)
        if (match && kept[Number(match[1])]) {
          mapped[`oneOffs.${kept[Number(match[1])].index}.${match[2]}` as GrantFieldName] = message
        } else mapped[key as GrantFieldName] = message
      }
      show(
        mapped,
        null,
        s.oneOffs.flatMap((_, i) => [`oneOffs.${i}.title`, `oneOffs.${i}.dueOn`, `oneOffs.${i}.paymentFollowsAmount`])
      )
      return
    }

    setErrors({})
    setSaving(true)
    try {
      const result = await saveGrantV2({ ...parsed.value, grantId: view?.grant.id ?? null, timeZone })
      if (result.ok) {
        toast.success(`${view ? "Saved" : "Added"} ${parsed.value.funderName}`)
        onDone()
        return
      }
      if (result.reason === "donor_not_found") {
        show({ donorId: "That person is no longer in Donors. Link someone else, or remove the link." })
      } else show({}, refusalMessage(result.reason))
    } catch {
      show({}, MESSAGES.saveFailed)
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!view) return
    setSaving(true)
    setFormError(null)
    try {
      const result = await deleteGrantV2({ grantId: view.grant.id })
      if (result.ok) {
        toast.success(`Deleted ${view.grant.funderName}`)
        onDone()
        return
      }
      setConfirmDelete(false)
      show({}, refusalMessage(result.reason))
    } catch {
      setConfirmDelete(false)
      show({}, MESSAGES.saveFailed)
    } finally {
      setSaving(false)
    }
  }

  const describe = (f: GrantFieldName) => (errors[f] ? `${f}-error` : undefined)
  const rowErrors = errors as Record<string, string | undefined>

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {formError && (
        <p ref={formErrorRef} tabIndex={-1} role="alert" className="m-0 text-base text-red outline-none">
          {formError}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Field id="grant-funderName" label="Funder">
          <input
            id="grant-funderName"
            type="text"
            autoComplete="off"
            value={s.funderName}
            onChange={text("funderName")}
            aria-required="true"
            aria-invalid={errors.funderName ? true : undefined}
            aria-describedby={describe("funderName")}
            className={INPUT}
          />
          <FieldError field="funderName" message={errors.funderName} />
        </Field>
        <FunderLink linked={s.linked} onChange={(next) => set("linked", next)} error={errors.donorId} />
      </div>

      <Field id="grant-purpose" label="What it is for">
        <input
          id="grant-purpose"
          type="text"
          autoComplete="off"
          value={s.purpose}
          onChange={text("purpose")}
          aria-invalid={errors.purpose ? true : undefined}
          aria-describedby={describe("purpose")}
          className={INPUT}
        />
        <FieldError field="purpose" message={errors.purpose} />
      </Field>

      <RadioGroup
        legend="Kind"
        name="grant-kind"
        firstId="grant-kind"
        value={s.kind}
        options={[
          { value: "reimbursement", label: "Reimbursement contract" },
          { value: "award", label: "Award" },
        ]}
        onChange={(value) => set("kind", value)}
        error={errors.kind}
        errorField="kind"
      />

      <Field id="grant-awardedAmount" label="Amount awarded">
        <div className="relative">
          <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-2">
            $
          </span>
          <input
            id="grant-awardedAmount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={s.awardedAmount}
            onChange={text("awardedAmount")}
            aria-required="true"
            aria-invalid={errors.awardedAmount ? true : undefined}
            aria-describedby={describe("awardedAmount")}
            className={`${INPUT} pl-7 tabular-nums`}
          />
        </div>
        <FieldError field="awardedAmount" message={errors.awardedAmount} />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="grant-startsOn" label="Starts">
          <input
            id="grant-startsOn"
            type="date"
            value={s.startsOn}
            onChange={text("startsOn")}
            aria-required="true"
            aria-invalid={errors.startsOn ? true : undefined}
            aria-describedby={describe("startsOn")}
            className={`${INPUT} tabular-nums`}
          />
          <FieldError field="startsOn" message={errors.startsOn} />
        </Field>
        <Field id="grant-endsOn" label="Ends">
          <input
            id="grant-endsOn"
            type="date"
            value={s.endsOn}
            onChange={text("endsOn")}
            aria-required={s.cadence !== "" ? "true" : undefined}
            aria-invalid={errors.endsOn ? true : undefined}
            aria-describedby={describe("endsOn")}
            className={`${INPUT} tabular-nums`}
          />
          <FieldError field="endsOn" message={errors.endsOn} />
        </Field>
      </div>

      <RadioGroup
        legend="Repeating deadline"
        name="grant-cadence"
        firstId="grant-repeatCadence"
        value={s.cadence}
        options={[
          { value: "", label: "None" },
          { value: "monthly", label: "Every month" },
          { value: "quarterly", label: "Every three months" },
        ]}
        onChange={(value) => set("cadence", value)}
        error={errors.repeatCadence}
        errorField="repeatCadence"
      />

      {s.cadence !== "" && (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="grant-repeatDay" label="Due on day">
              <input
                id="grant-repeatDay"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={s.repeatDay}
                onChange={text("repeatDay")}
                aria-invalid={errors.repeatDay ? true : undefined}
                aria-describedby={`grant-day-hint${errors.repeatDay ? ` ${describe("repeatDay")}` : ""}`}
                className={`${INPUT} tabular-nums`}
              />
              <FieldError field="repeatDay" message={errors.repeatDay} />
            </Field>
            <Field id="grant-repeatLabel" label="Called">
              <input
                id="grant-repeatLabel"
                type="text"
                autoComplete="off"
                value={label}
                onChange={(e) => setS((prev) => ({ ...prev, repeatLabel: e.target.value, labelTouched: true }))}
                aria-invalid={errors.repeatLabel ? true : undefined}
                aria-describedby={describe("repeatLabel")}
                className={INPUT}
              />
              <FieldError field="repeatLabel" message={errors.repeatLabel} />
            </Field>
          </div>
          <p id="grant-day-hint" className="m-0 text-sm leading-5 text-ink-2">
            Day 31 means the last day of shorter months.
          </p>
          {preview && (
            <p data-testid="grant-schedule-preview" className="m-0 text-ink">
              {preview}
            </p>
          )}
          {replace && (
            <p data-testid="grant-replace-note" className="m-0 text-ink-2">
              {replace}
            </p>
          )}
        </div>
      )}

      <OneOffRows
        rows={s.oneOffs}
        errors={rowErrors}
        onChange={(rows) => set("oneOffs", rows)}
        onAdd={() => s.oneOffs.length < MAX_ONE_OFFS && set("oneOffs", [...s.oneOffs, newRow()])}
        disabled={saving}
      />

      <Field id="grant-note" label="Note">
        <textarea
          id="grant-note"
          rows={3}
          value={s.note}
          onChange={text("note")}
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
          {saving ? "Saving…" : view ? "Save" : "Add grant"}
        </button>
      </div>

      {view && canDelete && (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          {confirmDelete ? (
            <>
              <p role="alert" className="m-0 text-ink">
                Delete the {view.grant.funderName} grant? Its deadlines and payments go with it. This can&apos;t be undone.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={BTN_DANGER} onClick={remove} disabled={saving}>
                  Delete grant
                </button>
                <button type="button" className={BTN_TEXT} onClick={() => setConfirmDelete(false)} disabled={saving}>
                  Keep it
                </button>
              </div>
            </>
          ) : (
            <div>
              <button type="button" className={BTN_DANGER} onClick={() => setConfirmDelete(true)} disabled={saving}>
                Delete this grant
              </button>
            </div>
          )}
        </div>
      )}
    </form>
  )
}
