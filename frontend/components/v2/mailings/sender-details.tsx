"use client"

import * as React from "react"
import { toast } from "sonner"

import { saveSenderSettingsV2 } from "@/app/actions/mailings"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { TextField } from "@/components/v2/mailings/shared"
import type { SenderSettings } from "@/lib/mailings/types"

type Field = "senderName" | "postalAddress" | "givingUrl"
type Errors = Partial<Record<Field, string>>

const FIELD_IDS: Record<Field, string> = {
  senderName: "sender-name",
  postalAddress: "sender-address",
  givingUrl: "sender-giving",
}
const FIELD_ORDER: Field[] = ["senderName", "postalAddress", "givingUrl"]
const FAILED = "Couldn't save that. Try again."

interface SenderDetailsProps {
  sender: SenderSettings | null
  /** The organisation's name, offered as the name donors see until one is saved. */
  orgName: string
  onSaved: (sender: SenderSettings) => void
  onCancel?: () => void
}

/** The three sending details: the name donors see, the postal address, and an optional giving-page link. */
export function SenderDetails({ sender, orgName, onSaved, onCancel }: SenderDetailsProps) {
  const [values, setValues] = React.useState({
    senderName: sender?.senderName ?? orgName,
    postalAddress: sender?.postalAddress ?? "",
    givingUrl: sender?.givingUrl ?? "",
  })
  const [errors, setErrors] = React.useState<Errors>({})
  const [formError, setFormError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const formErrorRef = React.useRef<HTMLParagraphElement>(null)

  const set = (field: Field) => (value: string) => setValues((prev) => ({ ...prev, [field]: value }))

  function show(next: Errors, form: string | null = null) {
    setErrors(next)
    setFormError(form)
    const first = FIELD_ORDER.find((f) => next[f])
    requestAnimationFrame(() => {
      if (first) document.getElementById(FIELD_IDS[first])?.focus()
      else formErrorRef.current?.focus()
    })
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const next: Errors = {}
    if (values.senderName.trim() === "") next.senderName = "Add the name donors see."
    if (values.postalAddress.trim() === "") next.postalAddress = "Add the postal address."
    if (Object.keys(next).length > 0) return show(next)

    setErrors({})
    setFormError(null)
    setSaving(true)
    try {
      const result = await saveSenderSettingsV2({
        senderName: values.senderName.trim(),
        postalAddress: values.postalAddress.trim(),
        givingUrl: values.givingUrl.trim(),
      })
      if (result.ok) {
        toast.success("Sending details saved")
        onSaved(result.sender)
        return
      }
      if (result.reason === "invalid" && result.field) {
        show({ [result.field]: result.message ?? FAILED })
      } else if (result.reason === "forbidden") {
        show({}, result.message ?? "Only an owner or admin can change the sending details.")
      } else if (result.reason === "not_set_up") {
        show({}, "Group email is not set up here yet.")
      } else {
        show({}, result.message ?? FAILED)
      }
    } catch {
      show({}, FAILED)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4" data-testid="sender-details-form">
      {formError && (
        <p ref={formErrorRef} tabIndex={-1} role="alert" className="m-0 text-base text-red outline-none">
          {formError}
        </p>
      )}
      <TextField
        id={FIELD_IDS.senderName}
        label="The name donors see"
        value={values.senderName}
        onChange={set("senderName")}
        error={errors.senderName}
      />
      <TextField
        id={FIELD_IDS.postalAddress}
        label="The organisation's postal address"
        value={values.postalAddress}
        onChange={set("postalAddress")}
        error={errors.postalAddress}
        multiline
        rows={3}
        hint="The law asks for a postal address at the bottom of every group email."
        autoComplete="street-address"
      />
      <TextField
        id={FIELD_IDS.givingUrl}
        label="Link to your giving page"
        value={values.givingUrl}
        onChange={set("givingUrl")}
        error={errors.givingUrl}
        type="url"
        optional
        hint="A Give now button fills this in for you."
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={BTN_SECONDARY} disabled={saving} data-testid="sender-save">
          {saving ? "Saving…" : "Save sending details"}
        </button>
        {onCancel && (
          <button type="button" className={BTN_TEXT} onClick={onCancel} disabled={saving}>
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}
