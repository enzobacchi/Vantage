"use client"

import * as React from "react"

import { saveCampaignV2 } from "@/app/actions/campaigns"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { useReturnFocus } from "@/components/v2/return-focus"
import { parseCampaignInput, toCampaignInput } from "@/lib/campaigns/input"
import type { Campaign, CampaignField, CampaignInput } from "@/lib/campaigns/types"

interface CampaignDialogProps {
  open: boolean
  /** Null starts a new campaign. */
  campaign: Campaign | null
  onClose: () => void
  onSaved: (result: { id: string; name: string; created: boolean }) => void
}

const FIELD_ORDER: CampaignField[] = ["name", "goal", "startsOn", "endsOn"]
const INPUT_ID: Record<CampaignField, string> = {
  name: "campaign-name",
  goal: "campaign-goal",
  startsOn: "campaign-starts",
  endsOn: "campaign-ends",
}
const SETUP_MESSAGE = "Campaigns are being set up. Try again in a few minutes."
const NOT_FOUND_MESSAGE = "That campaign is no longer here. Reload the page."
const FAILED_MESSAGE = "Couldn't save that. Try again."

type Errors = Partial<Record<CampaignField, string>>

function titleOf(campaign: Campaign | null): string {
  if (!campaign) return "Start a campaign"
  return campaign.goal === null && campaign.startsOn === null && campaign.endsOn === null
    ? "Set a goal"
    : "Change goal or dates"
}

export function CampaignDialog(props: CampaignDialogProps) {
  const returnFocus = useReturnFocus()
  return (
    <Dialog open={props.open} onOpenChange={(next) => !next && props.onClose()}>
      <DialogContent
        data-testid="campaign-dialog"
        className="max-h-[85dvh] overflow-y-auto sm:max-w-lg"
        {...returnFocus}
      >
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">{titleOf(props.campaign)}</DialogTitle>
          <DialogDescription className="sr-only">Name, goal and dates for this campaign.</DialogDescription>
        </DialogHeader>
        <CampaignForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null
  return (
    <p id={id} role="alert" className="m-0 text-base text-red">
      {message}
    </p>
  )
}

function CampaignForm({ campaign, onClose, onSaved }: CampaignDialogProps) {
  const [values, setValues] = React.useState<CampaignInput>(() => toCampaignInput(campaign))
  const [errors, setErrors] = React.useState<Errors>({})
  const [formError, setFormError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const formErrorRef = React.useRef<HTMLParagraphElement>(null)

  const set = (field: CampaignField) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((prev) => ({ ...prev, [field]: e.target.value }))

  function show(next: Errors, form: string | null = null) {
    setErrors(next)
    setFormError(form)
    const first = FIELD_ORDER.find((f) => next[f])
    requestAnimationFrame(() => {
      if (first) document.getElementById(INPUT_ID[first])?.focus()
      else formErrorRef.current?.focus()
    })
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const checked = parseCampaignInput(values)
    if (!checked.ok) return show(checked.errors)

    setErrors({})
    setFormError(null)
    setSaving(true)
    try {
      const result = await saveCampaignV2({ id: campaign?.id, ...values })
      if (result.ok) {
        onSaved({ id: result.id, name: result.name, created: result.created })
        return
      }
      if (result.reason === "invalid") show(result.errors)
      else if (result.reason === "duplicate") {
        show({
          name: `There is already a campaign called "${values.name.trim()}". Find it on this page and change it there.`,
        })
      } else if (result.reason === "not_found") show({}, NOT_FOUND_MESSAGE)
      else if (result.reason === "setup") show({}, SETUP_MESSAGE)
      else show({}, FAILED_MESSAGE)
    } catch {
      show({}, FAILED_MESSAGE)
    } finally {
      setSaving(false)
    }
  }

  const describe = (field: CampaignField) => (errors[field] ? `campaign-${field}-error` : undefined)

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {formError && (
        <p ref={formErrorRef} tabIndex={-1} role="alert" className="m-0 text-base text-red outline-none">
          {formError}
        </p>
      )}

      <Field id="campaign-name" label="Name">
        <input
          id="campaign-name"
          type="text"
          autoComplete="off"
          value={values.name}
          onChange={set("name")}
          aria-required="true"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={describe("name")}
          className={INPUT}
        />
        <FieldError id="campaign-name-error" message={errors.name} />
      </Field>

      <Field id="campaign-goal" label="Goal">
        <div className="relative">
          <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-2">
            $
          </span>
          <input
            id="campaign-goal"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={values.goal}
            onChange={set("goal")}
            aria-invalid={errors.goal ? true : undefined}
            aria-describedby={describe("goal")}
            className={`${INPUT} pl-7 tabular-nums`}
          />
        </div>
        <FieldError id="campaign-goal-error" message={errors.goal} />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="campaign-starts" label="Starts">
          <input
            id="campaign-starts"
            type="date"
            value={values.startsOn}
            onChange={set("startsOn")}
            aria-invalid={errors.startsOn ? true : undefined}
            aria-describedby={describe("startsOn")}
            className={`${INPUT} tabular-nums`}
          />
          <FieldError id="campaign-startsOn-error" message={errors.startsOn} />
        </Field>
        <Field id="campaign-ends" label="Ends">
          <input
            id="campaign-ends"
            type="date"
            value={values.endsOn}
            onChange={set("endsOn")}
            aria-invalid={errors.endsOn ? true : undefined}
            aria-describedby={describe("endsOn")}
            className={`${INPUT} tabular-nums`}
          />
          <FieldError id="campaign-endsOn-error" message={errors.endsOn} />
        </Field>
      </div>

      <p className="m-0 text-sm leading-5 text-ink-2">
        Gifts tagged to this campaign and dated from the start to the end count toward it.
      </p>

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button type="submit" data-testid="campaign-save" className={BTN_SECONDARY} disabled={saving}>
          {saving ? "Saving…" : campaign ? "Save" : "Start campaign"}
        </button>
      </div>
    </form>
  )
}
