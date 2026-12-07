"use client"

import { useEffect, useId, useRef } from "react"

import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { cn } from "@/lib/utils"

// The red outlined button other v2 windows use for deleting (see ask-dialog.tsx, bulk-dialogs.tsx).
const BTN_DANGER =
  "cursor-pointer transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none inline-flex h-11 items-center justify-center gap-2 rounded-xl border-[1.5px] border-red bg-background px-5 font-semibold text-red hover:bg-surface-2"

interface DeleteConfirmProps {
  taskText: string
  /** The delete request is in flight. */
  busy: boolean
  onDelete: () => void
  onKeep: () => void
}

/**
 * The question that takes a row's place before a task is deleted. Focus starts on Keep, so a stray
 * Enter never deletes; Escape keeps the task.
 */
export function DeleteConfirm({ taskText, busy, onDelete, onKeep }: DeleteConfirmProps) {
  const keepRef = useRef<HTMLButtonElement>(null)
  const questionId = useId()

  // The menu item that opened this is gone, so focus goes straight to the safe choice.
  useEffect(() => {
    keepRef.current?.focus()
  }, [])

  return (
    <li
      data-testid="task-delete-confirm"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation()
          onKeep()
        }
      }}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border py-3"
    >
      <div className="min-w-0 flex-[1_1_240px]">
        <p className="m-0 break-words text-ink">{taskText}</p>
        <p id={questionId} className="m-0 text-sm leading-5 text-ink-2">
          Delete this task? It can&apos;t be brought back.
        </p>
      </div>
      <div role="group" aria-label="Delete this task?" aria-describedby={questionId} className="flex gap-2">
        <button type="button" data-testid="task-delete-yes" disabled={busy} onClick={onDelete} className={BTN_DANGER}>
          {busy ? "Deleting…" : "Delete"}
        </button>
        <button
          ref={keepRef}
          type="button"
          data-testid="task-delete-keep"
          disabled={busy}
          onClick={onKeep}
          className={cn(BTN_SECONDARY)}
        >
          Keep
        </button>
      </div>
    </li>
  )
}
