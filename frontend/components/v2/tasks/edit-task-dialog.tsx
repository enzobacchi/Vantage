"use client"

import * as React from "react"
import { toast } from "sonner"

import { updateTaskV2 } from "@/app/actions/task-owners"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { OwnerSelect } from "@/components/v2/tasks/owner-select"
import { V2_WINDOW_TOP } from "@/components/v2/phone/window-fit"
import { useReturnFocus } from "@/components/v2/return-focus"
import { isUnchanged, TASK_TEXT_MAX, taskFormErrors, type EditTaskInput } from "@/lib/tasks/edit"
import { choiceFromOwner, ownerFromChoice, type Teammate } from "@/lib/tasks/owners"
import { cn } from "@/lib/utils"

const INPUT =
  "h-11 w-full rounded-xl border border-border-strong bg-background px-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"

export interface EditableTask {
  kind: EditTaskInput["kind"]
  id: string
  text: string
  /** "YYYY-MM-DD" */
  dueDay: string
  donor: { id: string; name: string } | null
  ownerId: string | null
}

interface EditTaskDialogProps {
  /** The task being edited; null keeps the window closed. */
  task: EditableTask | null
  onClose: () => void
  team: readonly Teammate[]
  userId: string
  /** Owners are available and the team has two or more people. */
  showOwner: boolean
  /** After a successful save: the screen reloads its list. */
  onSaved: () => void
  /** The task was changed, finished or deleted elsewhere: the screen reloads. */
  onStale: () => void
}

export function EditTaskDialog({ task, onClose, team, userId, showOwner, onSaved, onStale }: EditTaskDialogProps) {
  const returnFocus = useReturnFocus()
  return (
    <Dialog open={task !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        {...returnFocus}
        data-testid="edit-task-dialog"
        className={`max-h-[85dvh] overflow-y-auto sm:max-w-md ${V2_WINDOW_TOP}`}
      >
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">Edit task</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            {task ? (task.donor ? `About ${task.donor.name}` : "To-do") : ""}
          </DialogDescription>
        </DialogHeader>
        {task && (
          <EditTaskForm
            // A new task starts a fresh form.
            key={`${task.kind}:${task.id}`}
            task={task}
            team={team}
            userId={userId}
            showOwner={showOwner}
            onClose={onClose}
            onSaved={onSaved}
            onStale={onStale}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

interface Errors {
  text?: string
  due?: string
  owner?: string
}

function EditTaskForm({
  task,
  team,
  userId,
  showOwner,
  onClose,
  onSaved,
  onStale,
}: {
  task: EditableTask
  team: readonly Teammate[]
  userId: string
  showOwner: boolean
  onClose: () => void
  onSaved: () => void
  onStale: () => void
}) {
  const [text, setText] = React.useState(task.text)
  const [due, setDue] = React.useState(task.dueDay)
  const [owner, setOwner] = React.useState(() => choiceFromOwner(task.ownerId))
  const [errors, setErrors] = React.useState<Errors>({})
  const [saving, setSaving] = React.useState(false)

  const textRef = React.useRef<HTMLInputElement>(null)
  const dueRef = React.useRef<HTMLInputElement>(null)
  const ownerRef = React.useRef<HTMLButtonElement>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const found = taskFormErrors({ text, due })
    if (found.text || found.due) {
      setErrors(found)
      if (found.text) textRef.current?.focus()
      else dueRef.current?.focus()
      return
    }
    const ownerId = showOwner ? ownerFromChoice(owner) : undefined
    const trimmed = text.trim()
    if (
      isUnchanged(
        { text: trimmed, due, ownerId },
        { text: task.text, due: task.dueDay, ownerId: showOwner ? task.ownerId : undefined }
      )
    ) {
      onClose()
      return
    }
    setErrors({})
    setSaving(true)
    try {
      const result = await updateTaskV2({
        kind: task.kind,
        id: task.id,
        text: trimmed,
        due,
        ownerId,
        was: { text: task.text, due: task.dueDay, ownerId: showOwner ? task.ownerId : undefined },
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      })
      if (result.ok) {
        toast.success("Saved")
        onClose()
        onSaved()
        return
      }
      if (result.reason === "stale" || result.reason === "not_found") {
        toast("That one was already changed.")
        onClose()
        onStale()
        return
      }
      if (result.reason === "not_member") {
        setErrors({ owner: "They are no longer on the team." })
        ownerRef.current?.focus()
        return
      }
      if (result.reason === "invalid") {
        setErrors({ text: "Check what you typed and try again." })
        textRef.current?.focus()
        return
      }
      toast.error("Couldn't save that. Try again.")
    } catch {
      toast.error("Couldn't save that. Try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor="edit-task-text" className="font-semibold text-ink">
          What needs doing
        </label>
        <input
          ref={textRef}
          id="edit-task-text"
          data-testid="edit-task-text"
          type="text"
          autoComplete="off"
          maxLength={TASK_TEXT_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          required
          aria-invalid={errors.text ? true : undefined}
          aria-describedby={errors.text ? "edit-task-text-error" : undefined}
          className={INPUT}
        />
        {errors.text && (
          <p id="edit-task-text-error" role="alert" className="m-0 text-base text-red">
            {errors.text}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="edit-task-due" className="font-semibold text-ink">
          Due
        </label>
        <input
          ref={dueRef}
          id="edit-task-due"
          data-testid="edit-task-due"
          type="date"
          value={due}
          onChange={(e) => setDue(e.target.value)}
          required
          aria-invalid={errors.due ? true : undefined}
          aria-describedby={errors.due ? "edit-task-due-error" : undefined}
          className={cn(INPUT, "tabular-nums")}
        />
        {errors.due && (
          <p id="edit-task-due-error" role="alert" className="m-0 text-base text-red">
            {errors.due}
          </p>
        )}
      </div>

      {showOwner && (
        <OwnerSelect
          ref={ownerRef}
          id="edit-task-owner"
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

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button type="submit" data-testid="edit-task-save" className={BTN_SECONDARY} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  )
}
