"use client"

import * as React from "react"
import { Check } from "lucide-react"
import { toast } from "sonner"

import { setTaskDone, type Section } from "@/app/actions/home"
import { addTaskV2 } from "@/app/actions/tasks"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { OwnerSelect } from "@/components/v2/tasks/owner-select"
import type { FollowUp } from "@/lib/donor-profile/types"
import { defaultOwnerChoice, ownerFromChoice, type Teammate } from "@/lib/tasks/owners"
import { cn } from "@/lib/utils"

const UNDO_MS = 8000
const MARK_FAILED = "Couldn't mark that done. Try again."

const INPUT =
  "h-11 w-full rounded-xl border border-border-strong bg-background px-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"

/** Tomorrow in the browser's local time, as "YYYY-MM-DD". */
function tomorrowLocal(): string {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

interface ComingUpProps {
  donorId: string
  followUps: Section<FollowUp[]>
  /** What the add form needs; `showOwner` is false when owners are not available or the team is one person. */
  form: { team: Teammate[]; userId: string; showOwner: boolean }
  onRetry: () => void
  onChanged: () => void
}

export function ComingUp({ donorId, followUps, form, onRetry, onChanged }: ComingUpProps) {
  const [addOpen, setAddOpen] = React.useState(false)
  // Ids marked done and still inside their undo window.
  const [resolved, setResolved] = React.useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = React.useState<ReadonlySet<string>>(new Set())
  const timers = React.useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const changed = React.useRef(onChanged)
  React.useEffect(() => {
    changed.current = onChanged
  }, [onChanged])

  React.useEffect(() => {
    const pending = timers.current
    return () => {
      pending.forEach((t) => clearTimeout(t))
      pending.clear()
    }
  }, [])

  const flag = (set: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>, id: string, on: boolean) =>
    set((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  function startTimer(id: string) {
    const old = timers.current.get(id)
    if (old) clearTimeout(old)
    timers.current.set(
      id,
      setTimeout(() => {
        timers.current.delete(id)
        changed.current()
      }, UNDO_MS)
    )
  }

  function stopTimer(id: string) {
    const old = timers.current.get(id)
    if (old) clearTimeout(old)
    timers.current.delete(id)
  }

  async function markDone(id: string) {
    flag(setResolved, id, true)
    flag(setBusy, id, true)
    try {
      const result = await setTaskDone({ taskId: id, done: true })
      if (!result.ok) throw new Error("failed")
      startTimer(id)
    } catch {
      flag(setResolved, id, false)
      toast.error(MARK_FAILED)
    } finally {
      flag(setBusy, id, false)
    }
  }

  async function undo(id: string) {
    stopTimer(id)
    flag(setBusy, id, true)
    try {
      const result = await setTaskDone({ taskId: id, done: false })
      if (!result.ok) throw new Error("failed")
      flag(setResolved, id, false)
      changed.current()
    } catch {
      toast.error("Couldn't undo that. Try again.")
      startTimer(id)
    } finally {
      flag(setBusy, id, false)
    }
  }

  let body: React.ReactNode
  if (!followUps.ok) {
    body = <SectionError onRetry={onRetry} />
  } else if (followUps.data.length === 0) {
    body = <p className="m-0 text-ink-2">Nothing is waiting. Add a follow-up and it shows here.</p>
  } else {
    body = (
      <ul className="m-0 flex list-none flex-col p-0">
        {followUps.data.map((item) =>
          resolved.has(item.id) ? (
            <li
              key={item.id}
              data-testid="followup-resolved"
              className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border py-3"
            >
              <p role="status" className="m-0 flex items-center gap-2">
                <Check aria-hidden="true" className="size-[18px] shrink-0 text-green" strokeWidth={1.75} />
                <span className="font-semibold text-green">Done.</span>
              </p>
              <button type="button" className={BTN_TEXT} disabled={busy.has(item.id)} onClick={() => void undo(item.id)}>
                Undo
              </button>
            </li>
          ) : (
            <li
              key={item.id}
              data-testid="followup-item"
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border py-3"
            >
              <div className="min-w-0 flex-[1_1_220px] max-md:flex-[1_1_160px]">
                <p className="m-0 break-words text-ink">{item.text}</p>
                <p className="m-0 flex flex-wrap gap-x-4 text-sm leading-5 text-ink-2">
                  <span className={item.overdue ? "text-red" : undefined}>{item.dueLabel}</span>
                  {item.ownerLabel && <span>{item.ownerLabel}</span>}
                </p>
              </div>
              <button
                type="button"
                data-testid="followup-done"
                aria-label={`Mark done: ${item.text}`}
                className={BTN_SECONDARY}
                disabled={busy.has(item.id)}
                onClick={() => void markDone(item.id)}
              >
                Mark done
              </button>
            </li>
          )
        )}
      </ul>
    )
  }

  return (
    <section data-testid="followups" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="m-0 text-xl leading-7 font-bold tracking-[-0.01em]">Coming up</h2>
        <button type="button" data-testid="followup-add" className={BTN_TEXT} onClick={() => setAddOpen(true)}>
          Add a follow-up
        </button>
      </div>
      {body}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl leading-7 font-bold">Add a follow-up</DialogTitle>
            <DialogDescription className="text-base text-ink-2">It stays under Coming up until it is marked done.</DialogDescription>
          </DialogHeader>
          <AddFollowUpForm donorId={donorId} form={form} onClose={() => setAddOpen(false)} onSaved={onChanged} />
        </DialogContent>
      </Dialog>
    </section>
  )
}

function AddFollowUpForm({
  donorId,
  form,
  onClose,
  onSaved,
}: {
  donorId: string
  form: ComingUpProps["form"]
  onClose: () => void
  onSaved: () => void
}) {
  const [text, setText] = React.useState("")
  const [due, setDue] = React.useState(tomorrowLocal)
  const [owner, setOwner] = React.useState(() => defaultOwnerChoice(form.userId))
  const [errors, setErrors] = React.useState<{ text?: string; due?: string; owner?: string; form?: string }>({})
  const [saving, setSaving] = React.useState(false)
  const textRef = React.useRef<HTMLInputElement>(null)
  const dueRef = React.useRef<HTMLInputElement>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const subject = text.trim()
    const next: typeof errors = {}
    if (!subject) next.text = "Say what needs doing."
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) next.due = "Choose a due day."
    if (next.text || next.due) {
      setErrors(next)
      ;(next.text ? textRef : dueRef).current?.focus()
      return
    }
    setErrors({})
    setSaving(true)
    try {
      // The chosen day is stored at noon UTC (as Scout's tools store dates) so it reads as the
      // same day across US time zones. The follow-up is written through logTouchpoint().
      const ownerId = form.showOwner ? ownerFromChoice(owner) : undefined
      const result = await addTaskV2({ donorId, text: subject, due, ownerId })
      if (!result.ok) {
        if (result.reason === "not_member") {
          setErrors({ owner: "They are no longer on the team." })
        } else {
          setErrors({ form: "Couldn't add the follow-up. Try again." })
        }
        return
      }
      if (form.showOwner && ownerId && !result.ownerSaved) {
        toast.success("Follow-up added, but we couldn't set who it's for.")
      } else {
        toast.success("Follow-up added")
      }
      onClose()
      onSaved()
    } catch {
      setErrors({ form: "Couldn't add the follow-up. Try again." })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor="followup-text" className="font-semibold text-ink">
          What needs doing
        </label>
        <input
          ref={textRef}
          id="followup-text"
          type="text"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          required
          aria-invalid={errors.text ? true : undefined}
          aria-describedby={errors.text ? "followup-text-error" : undefined}
          className={INPUT}
        />
        {errors.text && (
          <p id="followup-text-error" role="alert" className="m-0 text-base text-red">
            {errors.text}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="followup-due" className="font-semibold text-ink">
          Due
        </label>
        <input
          ref={dueRef}
          id="followup-due"
          type="date"
          value={due}
          onChange={(e) => setDue(e.target.value)}
          required
          aria-invalid={errors.due ? true : undefined}
          aria-describedby={errors.due ? "followup-due-error" : undefined}
          className={cn(INPUT, "tabular-nums")}
        />
        {errors.due && (
          <p id="followup-due-error" role="alert" className="m-0 text-base text-red">
            {errors.due}
          </p>
        )}
      </div>
      {form.showOwner && (
        <OwnerSelect
          id="followup-owner"
          team={form.team}
          userId={form.userId}
          value={owner}
          onChange={(value) => {
            setOwner(value)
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
        <button type="submit" className={BTN_SECONDARY} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  )
}
