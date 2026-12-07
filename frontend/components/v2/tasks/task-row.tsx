"use client"

import Link from "next/link"
import { Check } from "lucide-react"

import { BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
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
}

export function TaskRow({ row, resolved, busy, team, quickLog, onDone, onUndo }: TaskRowProps) {
  if (resolved) {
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
        <button type="button" data-testid="task-undo" disabled={busy} onClick={() => onUndo(row)} className={BTN_TEXT}>
          Undo
        </button>
      </li>
    )
  }

  const parts: React.ReactNode[] = []
  if (row.donor) {
    parts.push(
      <Link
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
  if (team && row.addedByName) parts.push(<span key="by">Added by {row.addedByName}</span>)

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
    </li>
  )
}
