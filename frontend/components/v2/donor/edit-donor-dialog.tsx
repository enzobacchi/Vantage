"use client"

import * as React from "react"
import { toast } from "sonner"

import { updateDonor, type UpdateDonorInput } from "@/app/actions/donors"
import type { OrgAssignee } from "@/app/actions/team"
import { DonorAssigneeSelect } from "@/components/donors/donor-assignee-select"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import type { ProfileDonor } from "@/lib/donor-profile/types"
import { savedToast } from "@/lib/quickbooks/address-words"

export const INPUT =
  "h-11 w-full rounded-xl border border-border-strong bg-background px-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"

interface EditDonorDialogProps {
  donor: ProfileDonor
  assignees: OrgAssignee[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}

export function EditDonorDialog(props: EditDonorDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">{`Edit ${props.donor.name}`}</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            Changes show on the profile as soon as you save.
          </DialogDescription>
        </DialogHeader>
        <EditForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

type DonorType = ProfileDonor["donorType"]

function initial(donor: ProfileDonor) {
  return {
    displayName: donor.displayName ?? "",
    firstName: donor.firstName ?? "",
    lastName: donor.lastName ?? "",
    email: donor.email ?? "",
    phone: donor.phone ?? "",
    billingAddress: donor.billingAddress ?? "",
    city: donor.city ?? "",
    state: donor.state ?? "",
    zip: donor.zip ?? "",
    mailingAddress: donor.mailingAddress ?? "",
    mailingCity: donor.mailingCity ?? "",
    mailingState: donor.mailingState ?? "",
    mailingZip: donor.mailingZip ?? "",
    donorType: donor.donorType as DonorType,
    acquisitionSource: donor.acquisitionSource ?? "",
    externalId: donor.externalId ?? "",
  }
}

type Form = ReturnType<typeof initial>

export function Field({
  id,
  label,
  children,
}: {
  id: string
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-semibold text-ink">
        {label}
      </label>
      {children}
    </div>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
      <legend className="mb-1 p-0 text-sm leading-5 font-semibold text-ink-2">{title}</legend>
      {children}
    </fieldset>
  )
}

function EditForm({ donor, assignees, onOpenChange, onSaved }: EditDonorDialogProps) {
  const [form, setForm] = React.useState<Form>(() => initial(donor))
  const [assignedTo, setAssignedTo] = React.useState<string | null>(donor.assignedTo)
  const [error, setError] = React.useState<{ message: string; field: "first" | "name" | null } | null>(null)
  const [saving, setSaving] = React.useState(false)
  const firstRef = React.useRef<HTMLInputElement>(null)
  const nameRef = React.useRef<HTMLInputElement>(null)
  const errorRef = React.useRef<HTMLParagraphElement>(null)

  const individual = form.donorType === "individual"
  const set = (field: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [field]: e.target.value }))

  function fail(message: string, field: "first" | "name" | null) {
    setError({ message, field })
    // Wait for the field to be marked, then move focus: the invalid field, else the message.
    requestAnimationFrame(() => {
      if (field === "first") firstRef.current?.focus()
      else if (field === "name") nameRef.current?.focus()
      else errorRef.current?.focus()
    })
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    // Same rules as the v1 edit window: a person needs a first name and the name is
    // "first last"; any other kind of donor needs an organisation name.
    let displayName = form.displayName.trim()
    const first = form.firstName.trim()
    const last = form.lastName.trim()
    if (individual) {
      if (!first) return fail("First name is required.", "first")
      displayName = [first, last].filter(Boolean).join(" ")
    } else if (!displayName) {
      return fail("Organization name is required.", "name")
    }

    const input: UpdateDonorInput = {
      display_name: displayName,
      first_name: individual ? first || null : null,
      last_name: individual ? last || null : null,
      email: form.email || null,
      phone: form.phone || null,
      billing_address: form.billingAddress || null,
      city: form.city || null,
      state: form.state || null,
      zip: form.zip || null,
      mailing_address: form.mailingAddress || null,
      mailing_city: form.mailingCity || null,
      mailing_state: form.mailingState || null,
      mailing_zip: form.mailingZip || null,
      donor_type: form.donorType,
      acquisition_source: form.acquisitionSource || null,
      external_id: form.externalId || null,
    }
    // v1 saves an assignee change through updateDonor with assigned_to; only send it when it changed.
    if (assignedTo !== donor.assignedTo) input.assigned_to = assignedTo

    setError(null)
    setSaving(true)
    try {
      const { quickbooks } = await updateDonor(donor.id, input)
      toast.success(savedToast(quickbooks))
      onOpenChange(false)
      onSaved()
    } catch (err) {
      fail(err instanceof Error && err.message ? err.message : "Couldn't save the changes. Try again.", null)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="m-0 text-base text-red outline-none">
          {error.message}
        </p>
      )}

      <Group title="Name">
        <Field id="edit-donor-type" label="Type of donor">
          <select id="edit-donor-type" value={form.donorType} onChange={set("donorType")} className={INPUT}>
            <option value="individual">Individual</option>
            <option value="corporate">Corporate</option>
            <option value="school">School</option>
            <option value="church">Church</option>
          </select>
        </Field>
        {individual ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="edit-first-name" label="First name (required)">
              <input
                ref={firstRef}
                id="edit-first-name"
                type="text"
                autoComplete="given-name"
                value={form.firstName}
                onChange={set("firstName")}
                aria-invalid={error?.field === "first" ? true : undefined}
                className={INPUT}
              />
            </Field>
            <Field id="edit-last-name" label="Last name">
              <input
                id="edit-last-name"
                type="text"
                autoComplete="family-name"
                value={form.lastName}
                onChange={set("lastName")}
                className={INPUT}
              />
            </Field>
          </div>
        ) : (
          <Field id="edit-display-name" label="Organization name (required)">
            <input
              ref={nameRef}
              id="edit-display-name"
              type="text"
              autoComplete="organization"
              value={form.displayName}
              onChange={set("displayName")}
              aria-invalid={error?.field === "name" ? true : undefined}
              className={INPUT}
            />
          </Field>
        )}
      </Group>

      <Group title="Contact">
        <Field id="edit-email" label="Email">
          <input
            id="edit-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={form.email}
            onChange={set("email")}
            className={INPUT}
          />
        </Field>
        <Field id="edit-phone" label="Phone">
          <input
            id="edit-phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            value={form.phone}
            onChange={set("phone")}
            className={INPUT}
          />
        </Field>
      </Group>

      <Group title="Address">
        <Field id="edit-address" label="Street address">
          <input
            id="edit-address"
            type="text"
            autoComplete="street-address"
            value={form.billingAddress}
            onChange={set("billingAddress")}
            className={INPUT}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
          <Field id="edit-city" label="City">
            <input id="edit-city" type="text" autoComplete="address-level2" value={form.city} onChange={set("city")} className={INPUT} />
          </Field>
          <Field id="edit-state" label="State">
            <input id="edit-state" type="text" autoComplete="address-level1" value={form.state} onChange={set("state")} className={INPUT} />
          </Field>
          <Field id="edit-zip" label="ZIP code">
            <input
              id="edit-zip"
              type="text"
              autoComplete="postal-code"
              value={form.zip}
              onChange={set("zip")}
              className={`${INPUT} tabular-nums`}
            />
          </Field>
        </div>
      </Group>

      <Group title="Mailing address">
        <Field id="edit-mailing-address" label="Street address">
          <input
            id="edit-mailing-address"
            type="text"
            autoComplete="off"
            value={form.mailingAddress}
            onChange={set("mailingAddress")}
            className={INPUT}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
          <Field id="edit-mailing-city" label="City">
            <input id="edit-mailing-city" type="text" autoComplete="off" value={form.mailingCity} onChange={set("mailingCity")} className={INPUT} />
          </Field>
          <Field id="edit-mailing-state" label="State">
            <input id="edit-mailing-state" type="text" autoComplete="off" value={form.mailingState} onChange={set("mailingState")} className={INPUT} />
          </Field>
          <Field id="edit-mailing-zip" label="ZIP code">
            <input
              id="edit-mailing-zip"
              type="text"
              autoComplete="off"
              value={form.mailingZip}
              onChange={set("mailingZip")}
              className={`${INPUT} tabular-nums`}
            />
          </Field>
        </div>
      </Group>

      <Group title="Other">
        <Field id="edit-source" label="How they found us">
          <input
            id="edit-source"
            type="text"
            autoComplete="off"
            value={form.acquisitionSource}
            onChange={set("acquisitionSource")}
            className={INPUT}
          />
        </Field>
        <Field id="edit-external-id" label="ID from another system">
          <input
            id="edit-external-id"
            type="text"
            autoComplete="off"
            value={form.externalId}
            onChange={set("externalId")}
            className={INPUT}
          />
        </Field>
        <div role="group" aria-labelledby="edit-assignee-label" className="flex flex-col gap-2">
          <span id="edit-assignee-label" className="font-semibold text-ink">
            Who looks after this relationship
          </span>
          <DonorAssigneeSelect
            assignees={assignees}
            value={assignedTo}
            onChange={setAssignedTo}
            disabled={saving}
            triggerClassName="w-full rounded-xl border-border-strong bg-background text-base text-ink shadow-none data-[size=default]:h-11 dark:bg-background"
          />
        </div>
      </Group>

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={() => onOpenChange(false)} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className={BTN_SECONDARY} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  )
}
