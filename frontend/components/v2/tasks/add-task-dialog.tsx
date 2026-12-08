"use client"

import * as React from "react"
import { toast } from "sonner"

import { searchDonors, type SearchDonorResult } from "@/app/actions/search"
import { addTaskV2 } from "@/app/actions/tasks"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { OwnerSelect } from "@/components/v2/tasks/owner-select"
import { V2_WINDOW_TOP } from "@/components/v2/phone/window-fit"
import { formatCurrency } from "@/lib/format"
import { defaultOwnerChoice, NO_OWNER, ownerFromChoice, type Teammate } from "@/lib/tasks/owners"
import { cn } from "@/lib/utils"

const INPUT =
  "h-11 w-full rounded-xl border border-border-strong bg-background px-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"

const PILL =
  "relative inline-flex h-9 cursor-pointer items-center rounded-full border px-4 font-semibold transition-colors duration-150 ease-out after:absolute after:inset-x-0 after:-inset-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"

const SEARCH_DELAY_MS = 200
const MAX_MATCHES = 6

/** Tomorrow in the browser's local time, as "YYYY-MM-DD". */
function tomorrowLocal(): string {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

interface AddTaskDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  todosAvailable: boolean
  team: readonly Teammate[]
  userId: string
  /** Owners are available and the team has two or more people. */
  showOwner: boolean
  onSaved: () => void
}

export function AddTaskDialog({
  open,
  onOpenChange,
  todosAvailable,
  team,
  userId,
  showOwner,
  onSaved,
}: AddTaskDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="add-task-dialog" className={`max-h-[85dvh] overflow-y-auto sm:max-w-md ${V2_WINDOW_TOP}`}>
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">Add a task</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            It stays on Tasks until it is marked done.
          </DialogDescription>
        </DialogHeader>
        <AddTaskForm
          todosAvailable={todosAvailable}
          team={team}
          userId={userId}
          showOwner={showOwner}
          onClose={() => onOpenChange(false)}
          onSaved={onSaved}
        />
      </DialogContent>
    </Dialog>
  )
}

interface Person {
  id: string
  name: string
}

interface Errors {
  person?: string
  text?: string
  due?: string
  owner?: string
  form?: string
}

function AddTaskForm({
  todosAvailable,
  team,
  userId,
  showOwner,
  onClose,
  onSaved,
}: {
  todosAvailable: boolean
  team: readonly Teammate[]
  userId: string
  showOwner: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const [who, setWho] = React.useState<"person" | "none">("person")
  const [query, setQuery] = React.useState("")
  const [searched, setSearched] = React.useState<{ query: string; results: SearchDonorResult[] } | null>(null)
  const [person, setPerson] = React.useState<Person | null>(null)
  const [text, setText] = React.useState("")
  const [due, setDue] = React.useState(tomorrowLocal)
  const [owner, setOwner] = React.useState(() => defaultOwnerChoice(userId))
  const [errors, setErrors] = React.useState<Errors>({})
  const [saving, setSaving] = React.useState(false)

  const searchRef = React.useRef<HTMLInputElement>(null)
  const textRef = React.useRef<HTMLInputElement>(null)
  const dueRef = React.useRef<HTMLInputElement>(null)
  const ownerRef = React.useRef<HTMLButtonElement>(null)
  const searchId = React.useRef(0)
  const radioRefs = React.useRef<Record<"person" | "none", HTMLButtonElement | null>>({ person: null, none: null })

  const needsPerson = !todosAvailable || who === "person"
  const trimmed = query.trim()

  // Look up people 200ms after typing stops; an older answer never replaces a newer one.
  React.useEffect(() => {
    const id = ++searchId.current
    const timer = setTimeout(async () => {
      if (!trimmed) {
        setSearched(null)
        return
      }
      try {
        const results = await searchDonors(trimmed)
        if (id === searchId.current) setSearched({ query: trimmed, results })
      } catch {
        if (id === searchId.current) setSearched({ query: trimmed, results: [] })
      }
    }, SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [trimmed])

  function chooseWho(next: "person" | "none") {
    setWho(next)
    setErrors((e) => ({ ...e, person: undefined }))
    radioRefs.current[next]?.focus()
  }

  function onRadioKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault()
      chooseWho(who === "person" ? "none" : "person")
    }
  }

  function pick(match: SearchDonorResult) {
    setPerson({ id: match.id, name: match.display_name ?? "Unnamed" })
    setErrors((e) => ({ ...e, person: undefined }))
  }

  function change() {
    setPerson(null)
    setQuery("")
    setSearched(null)
    setTimeout(() => searchRef.current?.focus(), 0)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const subject = text.trim()
    const next: Errors = {}
    if (needsPerson && !person) next.person = "Choose who it is about."
    if (!subject) next.text = "Say what needs doing."
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) next.due = "Choose a due day."
    if (next.person || next.text || next.due) {
      setErrors(next)
      if (next.person) searchRef.current?.focus()
      else if (next.text) textRef.current?.focus()
      else dueRef.current?.focus()
      return
    }
    setErrors({})
    setSaving(true)
    try {
      const result = await addTaskV2({
        donorId: needsPerson && person ? person.id : null,
        text: subject,
        due,
        ownerId: showOwner ? ownerFromChoice(owner) : undefined,
      })
      if (result.ok) {
        if (!result.ownerSaved && showOwner && owner !== NO_OWNER) {
          toast("Task added, but we couldn't set who it's for.")
        } else {
          toast.success("Task added")
        }
        onClose()
        onSaved()
        return
      }
      if (result.reason === "not_member") {
        setErrors({ owner: "They are no longer on the team." })
        ownerRef.current?.focus()
        return
      }
      setErrors({
        form:
          result.reason === "not_found"
            ? "We couldn't find that person. Choose again."
            : result.reason === "unavailable"
              ? "To-dos can't be saved yet. Choose a person."
              : "Couldn't add the task. Try again.",
      })
    } catch {
      setErrors({ form: "Couldn't add the task. Try again." })
    } finally {
      setSaving(false)
    }
  }

  const matches = searched && searched.query === trimmed ? searched.results.slice(0, MAX_MATCHES) : null

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {todosAvailable && (
        <div className="flex flex-col gap-2">
          <span id="add-task-who-label" className="font-semibold text-ink">
            Who is it about?
          </span>
          <div role="radiogroup" aria-labelledby="add-task-who-label" className="flex flex-wrap gap-2">
            {(
              [
                { id: "person", label: "A person", testId: "add-task-who-person" },
                { id: "none", label: "No one in particular", testId: "add-task-who-none" },
              ] as const
            ).map((o) => {
              const checked = who === o.id
              return (
                <button
                  key={o.id}
                  ref={(el) => {
                    radioRefs.current[o.id] = el
                  }}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={checked ? 0 : -1}
                  data-testid={o.testId}
                  onClick={() => chooseWho(o.id)}
                  onKeyDown={onRadioKey}
                  className={cn(
                    PILL,
                    checked
                      ? "border-indigo bg-indigo-soft text-indigo-text"
                      : "border-border-strong text-ink-2 hover:bg-surface-2"
                  )}
                >
                  {o.label}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {needsPerson && (
        <div className="flex flex-col gap-2">
          {person ? (
            <>
              <span className="font-semibold text-ink">{todosAvailable ? "The person" : "Who is it about?"}</span>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p data-testid="add-task-person" className="m-0 min-w-0 break-words text-ink">
                  {person.name}
                </p>
                <button type="button" className={BTN_TEXT} onClick={change}>
                  Change
                </button>
              </div>
            </>
          ) : (
            <>
              <label htmlFor="add-task-search" className="font-semibold text-ink">
                Find the person
              </label>
              <input
                ref={searchRef}
                id="add-task-search"
                data-testid="add-task-search"
                type="text"
                autoComplete="off"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-invalid={errors.person ? true : undefined}
                aria-describedby={errors.person ? "add-task-person-error" : undefined}
                className={INPUT}
              />
              {matches && matches.length > 0 && (
                <ul className="m-0 flex list-none flex-col border-b border-border p-0">
                  {matches.map((m) => (
                    <li key={m.id} className="border-t border-border">
                      <button
                        type="button"
                        onClick={() => pick(m)}
                        className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-sm px-1 py-2 text-left text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"
                      >
                        <span className="min-w-0 break-words">{m.display_name ?? "Unnamed"}</span>
                        <span className="shrink-0 text-sm text-ink-2 tabular-nums">
                          {formatCurrency(m.total_lifetime_value)} lifetime
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {matches && matches.length === 0 && <p className="m-0 text-ink-2">No one by that name.</p>}
              {errors.person && (
                <p id="add-task-person-error" role="alert" className="m-0 text-base text-red">
                  {errors.person}
                </p>
              )}
            </>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <label htmlFor="add-task-text" className="font-semibold text-ink">
          What needs doing
        </label>
        <input
          ref={textRef}
          id="add-task-text"
          data-testid="add-task-text"
          type="text"
          autoComplete="off"
          maxLength={500}
          value={text}
          onChange={(e) => setText(e.target.value)}
          required
          aria-invalid={errors.text ? true : undefined}
          aria-describedby={errors.text ? "add-task-text-error" : undefined}
          className={INPUT}
        />
        {errors.text && (
          <p id="add-task-text-error" role="alert" className="m-0 text-base text-red">
            {errors.text}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="add-task-due" className="font-semibold text-ink">
          Due
        </label>
        <input
          ref={dueRef}
          id="add-task-due"
          data-testid="add-task-due"
          type="date"
          value={due}
          onChange={(e) => setDue(e.target.value)}
          required
          aria-invalid={errors.due ? true : undefined}
          aria-describedby={errors.due ? "add-task-due-error" : undefined}
          className={cn(INPUT, "tabular-nums")}
        />
        {errors.due && (
          <p id="add-task-due-error" role="alert" className="m-0 text-base text-red">
            {errors.due}
          </p>
        )}
      </div>

      {showOwner && (
        <OwnerSelect
          ref={ownerRef}
          id="add-task-owner"
          team={team}
          userId={userId}
          value={owner}
          onChange={(v) => {
            setOwner(v)
            setErrors((prev) => ({ ...prev, owner: undefined }))
          }}
          error={errors.owner}
        />
      )}

      {errors.form && (
        <p role="alert" className="m-0 text-base text-red">
          {errors.form}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button type="submit" data-testid="add-task-save" className={BTN_SECONDARY} disabled={saving}>
          {saving ? "Saving…" : "Add task"}
        </button>
      </div>
    </form>
  )
}
