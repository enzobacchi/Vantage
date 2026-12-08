"use client"

import * as React from "react"
import Link from "next/link"
import { toast } from "sonner"

import { addPersonV2 } from "@/app/actions/donors-list"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import type { AddPersonInput } from "@/lib/donors-list/types"

interface AddPersonDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdded: (person: { id: string; name: string }) => void
}

export function AddPersonDialog(props: AddPersonDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent data-testid="add-person-dialog" className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">Add a person</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            A person or an organisation. You can add the rest on their profile.
          </DialogDescription>
        </DialogHeader>
        <AddForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

type Kind = AddPersonInput["kind"]

const EMPTY = {
  kind: "individual" as Kind,
  firstName: "",
  lastName: "",
  organisationName: "",
  email: "",
  phone: "",
  address: "",
  city: "",
  state: "",
  zip: "",
}

type Form = typeof EMPTY

const NAME_MESSAGE = "Add a name first."
const LIMIT_MESSAGE = "You've reached your plan's donor limit. Upgrade the plan to add more."
const FAILED_MESSAGE = "Couldn't add them. Try again."

function AddForm({ onOpenChange, onAdded }: AddPersonDialogProps) {
  const [form, setForm] = React.useState<Form>(EMPTY)
  const [error, setError] = React.useState<{ message: string; limit: boolean; field: "name" | null } | null>(null)
  const [saving, setSaving] = React.useState(false)
  const nameRef = React.useRef<HTMLInputElement>(null)
  const errorRef = React.useRef<HTMLParagraphElement>(null)

  const individual = form.kind === "individual"
  const set = (field: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [field]: e.target.value }))

  function fail(message: string, opts: { limit?: boolean; field?: "name" } = {}) {
    setError({ message, limit: opts.limit ?? false, field: opts.field ?? null })
    requestAnimationFrame(() => {
      if (opts.field === "name") nameRef.current?.focus()
      else errorRef.current?.focus()
    })
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = Object.fromEntries(
      Object.entries(form).map(([k, v]) => [k, v.trim()])
    ) as Form
    const hasName = individual ? trimmed.firstName !== "" || trimmed.lastName !== "" : trimmed.organisationName !== ""
    if (!hasName) return fail(NAME_MESSAGE, { field: "name" })

    const input: AddPersonInput = { kind: form.kind }
    if (individual) {
      if (trimmed.firstName) input.firstName = trimmed.firstName
      if (trimmed.lastName) input.lastName = trimmed.lastName
    } else {
      input.organisationName = trimmed.organisationName
    }
    for (const key of ["email", "phone", "address", "city", "state", "zip"] as const) {
      if (trimmed[key]) input[key] = trimmed[key]
    }

    setError(null)
    setSaving(true)
    try {
      const result = await addPersonV2(input)
      if (result.ok) {
        toast(`Added ${result.name}`)
        onAdded({ id: result.id, name: result.name })
        setForm(EMPTY)
        onOpenChange(false)
      } else if (result.reason === "name") {
        fail(NAME_MESSAGE, { field: "name" })
      } else if (result.reason === "limit") {
        fail(LIMIT_MESSAGE, { limit: true })
      } else {
        fail(FAILED_MESSAGE)
      }
    } catch {
      fail(FAILED_MESSAGE)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {error && (
        <div className="flex flex-col gap-1">
          <p ref={errorRef} tabIndex={-1} role="alert" className="m-0 text-base text-red outline-none">
            {error.message}
          </p>
          {error.limit && (
            <Link prefetch={false} href="/settings?tab=billing" className={`${LINK_FOCUS} w-fit font-semibold text-indigo-text underline`}>
              Open billing
            </Link>
          )}
        </div>
      )}

      <Field id="add-person-kind" label="Kind">
        <select id="add-person-kind" value={form.kind} onChange={set("kind")} className={INPUT}>
          <option value="individual">Individual</option>
          <option value="corporate">Corporate</option>
          <option value="school">School</option>
          <option value="church">Church</option>
        </select>
      </Field>

      {individual ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="add-person-first-name" label="First name">
            <input
              ref={nameRef}
              id="add-person-first-name"
              type="text"
              autoComplete="given-name"
              value={form.firstName}
              onChange={set("firstName")}
              aria-invalid={error?.field === "name" ? true : undefined}
              className={INPUT}
            />
          </Field>
          <Field id="add-person-last-name" label="Last name">
            <input
              id="add-person-last-name"
              type="text"
              autoComplete="family-name"
              value={form.lastName}
              onChange={set("lastName")}
              className={INPUT}
            />
          </Field>
        </div>
      ) : (
        <Field id="add-person-name" label="Name">
          <input
            ref={nameRef}
            id="add-person-name"
            type="text"
            autoComplete="organization"
            value={form.organisationName}
            onChange={set("organisationName")}
            aria-invalid={error?.field === "name" ? true : undefined}
            className={INPUT}
          />
        </Field>
      )}

      <Field id="add-person-email" label="Email">
        <input
          id="add-person-email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={form.email}
          onChange={set("email")}
          className={INPUT}
        />
      </Field>
      <Field id="add-person-phone" label="Phone">
        <input
          id="add-person-phone"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          value={form.phone}
          onChange={set("phone")}
          className={INPUT}
        />
      </Field>
      <Field id="add-person-address" label="Street address">
        <input
          id="add-person-address"
          type="text"
          autoComplete="street-address"
          value={form.address}
          onChange={set("address")}
          className={INPUT}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
        <Field id="add-person-city" label="City">
          <input id="add-person-city" type="text" autoComplete="address-level2" value={form.city} onChange={set("city")} className={INPUT} />
        </Field>
        <Field id="add-person-state" label="State">
          <input id="add-person-state" type="text" autoComplete="address-level1" value={form.state} onChange={set("state")} className={INPUT} />
        </Field>
        <Field id="add-person-zip" label="ZIP">
          <input
            id="add-person-zip"
            type="text"
            autoComplete="postal-code"
            value={form.zip}
            onChange={set("zip")}
            className={`${INPUT} tabular-nums`}
          />
        </Field>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={() => onOpenChange(false)} disabled={saving}>
          Cancel
        </button>
        <button type="submit" data-testid="add-person-submit" className={BTN_SECONDARY} disabled={saving}>
          {saving ? "Adding…" : "Add person"}
        </button>
      </div>
    </form>
  )
}
