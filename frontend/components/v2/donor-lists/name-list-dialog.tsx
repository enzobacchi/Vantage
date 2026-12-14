"use client"

import * as React from "react"

import { Field, INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { DialogForm, Shell } from "@/components/v2/reports-v2/report-dialogs"
import { LIST_WORDS } from "@/lib/donor-lists/words"

const NAME_MAX = 120

/**
 * "Name this list": for Save as a list and Save a copy. The proposed name is filled in and
 * selected. `onSave` resolves to false when the save did not go through: the window then stays
 * open with the reason under the field.
 */
export function NameListDialog(props: {
  /** The proposed name; null closes the window. */
  proposed: string | null
  onClose(): void
  onSave(title: string): Promise<boolean>
}) {
  const [held, setHeld] = React.useState<{ proposed: string; epoch: number } | null>(null)
  if (props.proposed !== null && held?.proposed !== props.proposed) {
    setHeld({ proposed: props.proposed, epoch: (held?.epoch ?? 0) + 1 })
  }
  return (
    <Shell open={props.proposed !== null} onClose={props.onClose} title={LIST_WORDS.nameTitle} testId="name-list-dialog">
      {held && <NameForm key={held.epoch} proposed={held.proposed} onClose={props.onClose} onSave={props.onSave} />}
    </Shell>
  )
}

function NameForm({
  proposed,
  onClose,
  onSave,
}: {
  proposed: string
  onClose: () => void
  onSave: (title: string) => Promise<boolean>
}) {
  const [name, setName] = React.useState(proposed)
  const [fieldError, setFieldError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    inputRef.current?.select()
  }, [])

  async function submit() {
    const title = name.trim()
    if (title.length < 1 || title.length > NAME_MAX) {
      setFieldError(LIST_WORDS.nameInvalid)
      inputRef.current?.focus()
      return
    }
    setFieldError(null)
    setBusy(true)
    let saved = false
    try {
      saved = await onSave(title)
    } catch {
      saved = false
    }
    setBusy(false)
    if (!saved) {
      setFieldError(LIST_WORDS.saveError)
      inputRef.current?.focus()
    }
  }

  return (
    <DialogForm
      onSubmit={submit}
      onCancel={onClose}
      busy={busy}
      submitLabel={LIST_WORDS.save}
      busyLabel={LIST_WORDS.saving}
      cancelLabel={LIST_WORDS.cancel}
      error={null}
    >
      <Field id="name-list-name" label={LIST_WORDS.nameLabel}>
        <input
          ref={inputRef}
          id="name-list-name"
          data-testid="name-list-input"
          type="text"
          autoComplete="off"
          maxLength={NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? "name-list-error" : undefined}
          className={INPUT}
        />
        {fieldError && (
          <p id="name-list-error" role="alert" className="m-0 text-base text-red">
            {fieldError}
          </p>
        )}
      </Field>
    </DialogForm>
  )
}
