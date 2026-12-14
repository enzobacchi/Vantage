"use client"

import * as React from "react"

import { saveTemplateV2 } from "@/app/actions/templates-v2"
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { BTN_DANGER_TEXT, TextField } from "@/components/v2/mailings/shared"
import { ErrorLine, PANEL } from "@/components/v2/settings/shared"
import { IN_PLACE, SetupSheet } from "@/components/v2/setup/setup-sheet"
import {
  BLANK_BUTTONS,
  TEMPLATES_WORDS as W,
  checkTemplate,
  existsLine,
  insertAt,
  templateNameTaken,
  type TemplateField,
  type TemplateRow,
} from "@/lib/templates/rules"

const FIELD_ID: Record<TemplateField, string> = {
  name: "template-name",
  subject: "template-subject",
  body: "template-body",
}
const FIELD_ORDER: readonly TemplateField[] = ["name", "subject", "body"]

type Problems = Partial<Record<TemplateField, string>>

/**
 * "New template" and "Edit template": Name, Subject, Message, and three buttons that put a blank in
 * at the cursor. Give it a new `key` each time it is opened, so it always starts from the template
 * it was handed. Closing with typed changes asks first, in place.
 */
export function TemplateSheet({
  open,
  template,
  existing,
  onClose,
  onSaved,
  onGone,
}: {
  open: boolean
  /** The template being edited, or null for a new one. */
  template: TemplateRow | null
  /** Every template of the organisation, to catch a name that is taken before asking the server. */
  existing: readonly TemplateRow[]
  onClose: () => void
  onSaved: (id: string) => void
  /** The template was deleted by someone else while it was open here. */
  onGone: () => void
}) {
  const [values, setValues] = React.useState({
    name: template?.name ?? "",
    subject: template?.subject ?? "",
    body: template?.body ?? "",
  })
  const [problems, setProblems] = React.useState<Problems>({})
  const [formError, setFormError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [asking, setAsking] = React.useState(false)
  /** Where a blank goes: the subject or the message, whichever was last typed in. */
  const lastField = React.useRef<"subject" | "body" | null>(null)

  const dirty =
    values.name !== (template?.name ?? "") ||
    values.subject !== (template?.subject ?? "") ||
    values.body !== (template?.body ?? "")

  const field = (name: TemplateField) => document.getElementById(FIELD_ID[name]) as HTMLInputElement | HTMLTextAreaElement | null

  function set(name: TemplateField, value: string) {
    setValues((v) => ({ ...v, [name]: value }))
    if (problems[name]) setProblems((p) => ({ ...p, [name]: undefined }))
    if (formError) setFormError(null)
  }

  function show(next: Problems) {
    setProblems(next)
    const first = FIELD_ORDER.find((name) => next[name])
    if (first) requestAnimationFrame(() => field(first)?.focus())
  }

  function requestClose() {
    if (saving) return
    if (!dirty) return onClose()
    setAsking(true)
    requestAnimationFrame(() => document.getElementById("template-keep-editing")?.focus())
  }

  function keepEditing() {
    setAsking(false)
    requestAnimationFrame(() => field(lastField.current ?? "name")?.focus())
  }

  function insertBlank(token: string) {
    const target = lastField.current ?? "body"
    const el = field(target)
    // A field never typed in has no cursor worth trusting: the blank goes at the end.
    const touched = lastField.current !== null
    const next = insertAt(values[target], token, touched ? (el?.selectionStart ?? null) : null, touched ? (el?.selectionEnd ?? null) : null)
    set(target, next.text)
    lastField.current = target
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(next.cursor, next.cursor)
    })
  }

  async function save() {
    if (saving) return
    // Everything wrong is shown at once: what is missing, a blank Vantage doesn't know, a name that is taken.
    const checked = checkTemplate(values)
    const next: Problems = {}
    if (!checked.ok) for (const p of checked.problems) next[p.field] ??= p.message
    const name = values.name.replace(/\s+/g, " ").trim()
    if (!next.name && templateNameTaken(existing, name, template?.id)) next.name = existsLine(name)
    if (!checked.ok || next.name) return show(next)

    setSaving(true)
    setFormError(null)
    let result: Awaited<ReturnType<typeof saveTemplateV2>>
    try {
      result = await saveTemplateV2({ id: template?.id ?? null, ...checked.value })
    } catch {
      result = { ok: false, reason: "error" }
    }
    setSaving(false)

    if (result.ok) return onSaved(result.id)
    switch (result.reason) {
      case "invalid": {
        const next: Problems = {}
        for (const p of result.problems) next[p.field] ??= p.message
        return show(next)
      }
      case "exists":
        return show({ name: existsLine(checked.value.name) })
      case "not_found":
        return onGone()
      case "forbidden":
        return setFormError(W.forbidden)
      case "not_set_up":
        return setFormError(W.notSetUp)
      default:
        return setFormError(W.failed)
    }
  }

  return (
    <SetupSheet
      open={open}
      onClose={requestClose}
      testId="template-sheet"
      title={template ? W.editTitle : W.newTitle}
      description={W.sheetAbout}
    >
      <form
        noValidate
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <TextField
          id={FIELD_ID.name}
          label={W.name}
          hint={W.nameHint}
          value={values.name}
          onChange={(v) => set("name", v)}
          error={problems.name}
          disabled={saving}
        />
        <div onFocus={() => {
            lastField.current = "subject"
          }}>
          <TextField
            id={FIELD_ID.subject}
            label={W.subject}
            value={values.subject}
            onChange={(v) => set("subject", v)}
            error={problems.subject}
            disabled={saving}
          />
        </div>
        <div className="flex flex-col gap-3">
          <div onFocus={() => {
            lastField.current = "body"
          }}>
            <TextField
              id={FIELD_ID.body}
              label={W.body}
              value={values.body}
              onChange={(v) => set("body", v)}
              error={problems.body}
              disabled={saving}
              multiline
              rows={10}
            />
          </div>
          <div role="group" aria-labelledby="template-blanks-label" className="flex flex-col gap-2">
            <p id="template-blanks-label" className="m-0 text-sm leading-5 text-ink-2">
              {W.blanksLabel}
            </p>
            <div className="flex flex-wrap gap-2">
              {BLANK_BUTTONS.map((b) => (
                <button
                  key={b.name}
                  type="button"
                  data-testid={`template-blank-${b.name}`}
                  disabled={saving}
                  onClick={() => insertBlank(b.token)}
                  className={BTN_SECONDARY}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {formError && <ErrorLine>{formError}</ErrorLine>}

        {asking ? (
          <div
            {...IN_PLACE}
            role="group"
            aria-label={W.unsaved}
            data-testid="template-unsaved"
            className={PANEL}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation()
                keepEditing()
              }
            }}
          >
            <p className="m-0">{W.unsaved}</p>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" id="template-keep-editing" onClick={keepEditing} className={BTN_SECONDARY}>
                {W.keepEditing}
              </button>
              <button type="button" data-testid="template-close-anyway" onClick={onClose} className={BTN_DANGER_TEXT}>
                {W.closeAnyway}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" data-testid="template-save" disabled={saving} className={BTN_PRIMARY}>
              {saving ? W.saving : W.save}
            </button>
            <button type="button" disabled={saving} onClick={requestClose} className={BTN_TEXT}>
              {W.cancel}
            </button>
          </div>
        )}
      </form>
    </SetupSheet>
  )
}
