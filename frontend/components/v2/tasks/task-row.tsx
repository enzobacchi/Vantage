"use client"

import Link from "next/link"
import { useEffect, useRef } from "react"
import { Check } from "lucide-react"

import { BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { TaskMenu } from "@/components/v2/tasks/task-menu"
import type { TaskRow as TaskRowData } from "@/lib/tasks/types"
import { cn } from "@/lib/utils"

export interface RowQuickLog {
  enabled: boolean
  open: (donor: { id: string; name: string }) => void
}

interface TaskRowProps {
  row: TaskRowData
  /** Marked done and still inside its undo window. */
  resolved: boolean
  /** A save or an undo is in flight for this row. */
  busy: boolean
  team: boolean
  quickLog: RowQuickLog
  onDone: (row: TaskRowData) => void
  onUndo: (row: TaskRowData) => void
  onEdit: (row: TaskRowData) => void
  onDelete: (row: TaskRowData) => void
}

export function TaskRow({ row, resolved, busy, team, quickLog, onDone, onUndo, onEdit, onDelete }: TaskRowProps) {
  if (resolved) return <ResolvedRow row={row} busy={busy} onUndo={onUndo} />

  const parts: React.ReactNode[] = []
  if (row.donor) {
    parts.push(
      <Link
        prefetch={false}
        key="who"
        href={`/dashboard/donors/${row.donor.id}`}
        className={cn(LINK_FOCUS, "inline-flex min-h-11 items-center text-indigo-text hover:underline")}
      >
        {row.donor.name}
      </Link>
    )
  } else {
    parts.push(<span key="who">To-do</span>)
  }
  parts.push(
    <span key="due" className={row.state === "overdue" ? "text-red" : undefined}>
      {row.dueLabel}
    </span>
  )
  if (team && row.ownerLabel) parts.push(<span key="by">{row.ownerLabel}</span>)

  return (
    <li
      data-testid="task-row"
      data-kind={row.kind}
      data-key={row.key}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border py-3"
    >
      <button
        type="button"
        data-testid="task-done"
        aria-label={`Mark done: ${row.text}`}
        disabled={busy}
        onClick={() => onDone(row)}
        className={cn(BTN_SECONDARY, "w-11 shrink-0 rounded-full px-0")}
      >
        <Check aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
      </button>
      <div className="min-w-0 flex-[1_1_240px]">
        <p className="m-0 break-words text-ink">{row.text}</p>
        <p className="m-0 flex flex-wrap items-center text-sm leading-5 text-ink-2">
          {parts.map((part, i) => (
            <span key={i} className="inline-flex flex-wrap items-center">
              {i > 0 && (
                <span aria-hidden="true" className="px-1.5">
                  ·
                </span>
              )}
              {part}
            </span>
          ))}
        </p>
      </div>
      {/* The buttons stay together; on a phone they drop under the text, lined up with it (44px button + 16px gap). */}
      <div className="flex items-center gap-2 max-sm:ml-[60px]">
        {row.donor && quickLog.enabled && (
          <button
            type="button"
            disabled={busy}
            onClick={() => row.donor && quickLog.open({ id: row.donor.id, name: row.donor.name })}
            className={BTN_SECONDARY}
          >
            Log it
          </button>
        )}
        <span data-more-key={row.key} className="inline-flex">
          <TaskMenu taskText={row.text} disabled={busy} onEdit={() => onEdit(row)} onDelete={() => onDelete(row)} />
        </span>
      </div>
    </li>
  )
}

/**
 * "Done." with Undo, in place of the row. The Mark done button that had focus is gone, so when
 * focus was lost with it, Undo takes it: a keyboard user can undo within the eight seconds.
 */
function ResolvedRow({ row, busy, onUndo }: { row: TaskRowData; busy: boolean; onUndo: (row: TaskRowData) => void }) {
  const undoRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const active = document.activeElement
    if (!active || active === document.body) undoRef.current?.focus()
  }, [])
  return (
    <li
      data-testid="task-resolved"
      data-key={row.key}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border py-3"
    >
      <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-2">
        <Check aria-hidden="true" className="size-[18px] shrink-0 text-green" strokeWidth={1.75} />
        <span className="font-semibold text-green">Done.</span>
        <span className="min-w-0 break-words text-ink-2">{row.text}</span>
      </p>
      <button
        ref={undoRef}
        type="button"
        data-testid="task-undo"
        disabled={busy}
        onClick={() => onUndo(row)}
        className={BTN_TEXT}
      >
        Undo
      </button>
    </li>
  )
}
