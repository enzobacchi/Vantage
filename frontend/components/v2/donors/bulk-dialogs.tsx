"use client"

import * as React from "react"

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"

/** "1 person", "3 people". */
export function people(n: number): string {
  return n === 1 ? "1 person" : `${n} people`
}

// Destructive confirms: the secondary button in red (there is no on-red token for a filled one).
const BTN_DANGER =
  "cursor-pointer transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none inline-flex h-11 items-center justify-center gap-2 rounded-xl border-[1.5px] border-red bg-background px-5 font-semibold text-red hover:bg-surface-2"

interface BulkDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  /** Null: no confirm button, only Close (the empty-tags window). */
  confirmLabel: string | null
  savingLabel?: string
  confirmDisabled?: boolean
  destructive?: boolean
  /** Throw to keep the window open with the error line. */
  onConfirm: () => Promise<void>
  children?: React.ReactNode
}

export function BulkDialog(props: BulkDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent data-testid="bulk-dialog" className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">{props.title}</DialogTitle>
          <DialogDescription className="text-base text-ink-2">{props.description}</DialogDescription>
        </DialogHeader>
        <BulkDialogBody {...props} />
      </DialogContent>
    </Dialog>
  )
}

function BulkDialogBody({
  onOpenChange,
  confirmLabel,
  savingLabel = "Saving…",
  confirmDisabled,
  destructive,
  onConfirm,
  children,
}: BulkDialogProps) {
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState(false)
  const errorRef = React.useRef<HTMLParagraphElement>(null)

  React.useEffect(() => {
    if (error) errorRef.current?.focus()
  }, [error])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (confirmLabel === null) return
    setError(false)
    setSaving(true)
    try {
      await onConfirm()
      onOpenChange(false)
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {children}
      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="m-0 text-base text-red outline-none">
          Couldn&apos;t save that. Try again.
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={() => onOpenChange(false)} disabled={saving}>
          {confirmLabel === null ? "Close" : "Cancel"}
        </button>
        {confirmLabel !== null && (
          <button
            type="submit"
            data-testid="bulk-confirm"
            className={destructive ? BTN_DANGER : BTN_SECONDARY}
            disabled={saving || confirmDisabled}
          >
            {saving ? savingLabel : confirmLabel}
          </button>
        )}
      </div>
    </form>
  )
}

export interface RadioOption {
  value: string
  label: string
  detail?: string
}

/** Real radios in a fieldset, each option a 44px target. */
export function RadioList({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string
  name: string
  options: RadioOption[]
  value: string | null
  onChange: (value: string) => void
}) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
      <legend className="sr-only">{legend}</legend>
      {options.map((o) => (
        <label
          key={o.value}
          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 py-1 text-ink hover:bg-surface-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo"
        >
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            className="size-5 shrink-0 accent-indigo"
          />
          <span className="flex min-w-0 flex-col">
            <span className="font-semibold">{o.label}</span>
            {o.detail && <span className="text-sm leading-5 text-ink-2">{o.detail}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  )
}
