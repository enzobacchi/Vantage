"use client"

import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { DeleteConfirm } from "@/components/v2/tasks/delete-confirm"
import { TaskRow, type RowQuickLog } from "@/components/v2/tasks/task-row"
import { GROUP_CAP, visibleRows } from "@/lib/tasks/list"
import type { TaskGroup as TaskGroupData, TaskRow as TaskRowData } from "@/lib/tasks/types"

interface TaskGroupProps {
  group: TaskGroupData
  expanded: boolean
  onToggle: () => void
  resolved: ReadonlySet<string>
  busy: ReadonlySet<string>
  team: boolean
  quickLog: RowQuickLog
  onDone: (row: TaskRowData) => void
  onUndo: (row: TaskRowData) => void
  onEdit: (row: TaskRowData) => void
  /** Delete was chosen from a row's menu: the screen shows the question in its place. */
  onDelete: (row: TaskRowData) => void
  /** The key of the row asking to be deleted, if it is in this group. */
  confirming: string | null
  deleting: boolean
  onConfirmDelete: (row: TaskRowData) => void
  onKeep: (row: TaskRowData) => void
}

export function TaskGroup({
  group,
  expanded,
  onToggle,
  resolved,
  busy,
  team,
  quickLog,
  onDone,
  onUndo,
  onEdit,
  onDelete,
  confirming,
  deleting,
  onConfirmDelete,
  onKeep,
}: TaskGroupProps) {
  const open = group.rows.filter((r) => !resolved.has(r.key)).length
  const rows = visibleRows(group, expanded)
  return (
    <section data-testid="task-group" data-state={group.state} className="flex flex-col gap-2">
      <h2 className="m-0 text-xl leading-7 font-bold tracking-[-0.01em]">
        {group.title} <span className="font-normal text-ink-2 tabular-nums">· {open}</span>
      </h2>
      <ul className="m-0 flex list-none flex-col border-b border-border p-0">
        {rows.map((row) =>
          row.key === confirming ? (
            <DeleteConfirm
              key={row.key}
              taskText={row.text}
              busy={deleting}
              onDelete={() => onConfirmDelete(row)}
              onKeep={() => onKeep(row)}
            />
          ) : (
            <TaskRow
              key={row.key}
              row={row}
              resolved={resolved.has(row.key)}
              busy={busy.has(row.key)}
              team={team}
              quickLog={quickLog}
              onDone={onDone}
              onUndo={onUndo}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          )
        )}
      </ul>
      {group.rows.length > GROUP_CAP && (
        <div>
          <button type="button" aria-expanded={expanded} onClick={onToggle} className={BTN_TEXT}>
            {expanded ? "Show fewer" : `Show all ${group.rows.length}`}
          </button>
        </div>
      )}
    </section>
  )
}
