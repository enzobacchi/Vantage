"use client"

import * as React from "react"
import { toast } from "sonner"

import { logCall } from "@/app/donors/[id]/actions"
import type { Section } from "@/app/actions/home"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import type { NoteView } from "@/lib/donor-profile/types"

const SHOWN = 4

interface ThingsToRememberProps {
  donorId: string
  notes: Section<NoteView[]>
  onRetry: () => void
  onChanged: () => void
}

export function ThingsToRemember({ donorId, notes, onRetry, onChanged }: ThingsToRememberProps) {
  const [adding, setAdding] = React.useState(false)
  const [expanded, setExpanded] = React.useState(false)
  const [text, setText] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const addRef = React.useRef<HTMLButtonElement>(null)
  const areaRef = React.useRef<HTMLTextAreaElement>(null)
  const wasAdding = React.useRef(false)

  // Focus follows the form: into the field when it opens, back to "Add" when it closes.
  React.useEffect(() => {
    if (adding) areaRef.current?.focus()
    else if (wasAdding.current) addRef.current?.focus()
    wasAdding.current = adding
  }, [adding])

  function open() {
    setText("")
    setError(null)
    setAdding(true)
  }

  function close() {
    setAdding(false)
    setError(null)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = text.trim()
    if (!trimmed) {
      setError("Write the note first.")
      areaRef.current?.focus()
      return
    }
    setError(null)
    setSaving(true)
    try {
      await logCall(donorId, trimmed)
      toast.success("Note saved")
      setText("")
      setAdding(false)
      onChanged()
    } catch {
      setError("Couldn't save the note. Try again.")
      areaRef.current?.focus()
    } finally {
      setSaving(false)
    }
  }

  let body: React.ReactNode
  if (!notes.ok) {
    body = <SectionError onRetry={onRetry} />
  } else {
    const all = notes.data
    const visible = expanded ? all : all.slice(0, SHOWN)
    const hidden = all.length - SHOWN
    body = (
      <div className="flex flex-col">
        {adding && (
          <form onSubmit={save} noValidate className="flex flex-col gap-3 pb-4">
            <label htmlFor="note-text" className="font-semibold text-ink">
              Note
            </label>
            <textarea
              ref={areaRef}
              id="note-text"
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-invalid={error === "Write the note first." ? true : undefined}
              aria-describedby={error ? "note-error" : undefined}
              className="w-full rounded-xl border border-border-strong bg-background p-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
            />
            {error && (
              <p id="note-error" role="alert" className="m-0 text-base text-red">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={BTN_SECONDARY} disabled={saving}>
                {saving ? "Saving…" : "Save"}
              </button>
              <button type="button" className={BTN_TEXT} onClick={close} disabled={saving}>
                Cancel
              </button>
            </div>
          </form>
        )}
        {all.length === 0 ? (
          !adding && <p className="m-0 text-ink-2">No notes yet. Add what is worth remembering.</p>
        ) : (
          <ul data-testid="notes-list" className="m-0 flex list-none flex-col p-0">
            {visible.map((note) => (
              <li key={note.id} data-testid="note-item" className="border-t border-border py-3">
                <p className="m-0 font-medium break-words whitespace-pre-wrap text-ink">{note.text}</p>
                <p className="m-0 text-sm leading-5 text-ink-2">{note.sourceLabel}</p>
              </li>
            ))}
          </ul>
        )}
        {hidden > 0 && (
          <div>
            <button
              type="button"
              data-testid="notes-more"
              aria-expanded={expanded}
              className={BTN_TEXT}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? "Show fewer" : `${hidden} more`}
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <section data-testid="notes" className="h-full rounded-[20px] bg-surface p-6 md:p-7">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="m-0 text-xl leading-7 font-bold tracking-[-0.01em]">Things to remember</h2>
        <button
          ref={addRef}
          type="button"
          data-testid="notes-add"
          className={BTN_TEXT}
          onClick={open}
          disabled={adding}
        >
          Add
        </button>
      </div>
      {body}
    </section>
  )
}
