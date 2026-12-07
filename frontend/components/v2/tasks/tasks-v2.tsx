"use client"

import * as React from "react"
import { toast } from "sonner"

import { setTaskDone } from "@/app/actions/home"
import { getTasksV2, setTodoDone, type TasksV2Data } from "@/app/actions/tasks"
import { useNav } from "@/components/nav-context"
import { useQuickLog } from "@/components/touchpoints/quick-log"
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { ScoutLine } from "@/components/v2/scout-line"
import { AddTaskDialog } from "@/components/v2/tasks/add-task-dialog"
import { DoneList } from "@/components/v2/tasks/done-list"
import { TaskGroup } from "@/components/v2/tasks/task-group"
import { TasksSkeleton } from "@/components/v2/tasks/tasks-skeleton"
import { buildTaskRows, countTasks, filterTasks, groupTasks, showTeam } from "@/lib/tasks/list"
import { tasksSummary } from "@/lib/tasks/scout"
import type { DueState, TaskFilter, TaskItem, TaskRow } from "@/lib/tasks/types"
import { cn } from "@/lib/utils"

const UNDO_WINDOW_MS = 8000
const STALE_MS = 60_000
const SAVE_FAILED = "Couldn't save that. Try again."
const UNDO_FAILED = "Couldn't undo that. Try again."

const PILL =
  "relative inline-flex h-9 cursor-pointer items-center rounded-full border px-4 font-semibold transition-colors duration-150 ease-out after:absolute after:inset-x-0 after:-inset-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"

const EMPTY: TaskItem[] = []

function flag(set: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>, key: string, on: boolean) {
  set((prev) => {
    const next = new Set(prev)
    if (on) next.add(key)
    else next.delete(key)
    return next
  })
}

async function setDone(row: TaskRow, done: boolean): Promise<{ ok: boolean; changed: boolean }> {
  return row.kind === "todo"
    ? setTodoDone({ todoId: row.id, done })
    : setTaskDone({ taskId: row.id, done })
}

/** The Experience v2 Tasks screen: every open task by when it is due, done in one tap, and a new one added quickly. */
export function TasksV2() {
  const { activeView } = useNav()
  const quickLog = useQuickLog()
  const [data, setData] = React.useState<TasksV2Data | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [filter, setFilter] = React.useState<TaskFilter>("everyone")
  const [expanded, setExpanded] = React.useState<ReadonlySet<DueState>>(new Set())
  const [resolved, setResolved] = React.useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = React.useState<ReadonlySet<string>>(new Set())
  // Marked done and past the undo window: hidden until the next load confirms it.
  const [gone, setGone] = React.useState<ReadonlySet<string>>(new Set())
  const [addOpen, setAddOpen] = React.useState(false)
  const [doneVersion, setDoneVersion] = React.useState(0)
  const [announcement, setAnnouncement] = React.useState("")

  const requestId = React.useRef(0)
  const loadedAt = React.useRef<number | null>(null)
  const timers = React.useRef(new Map<string, ReturnType<typeof setTimeout>>())
  // Rows whose Undo is in flight: still a confirmation, but no clock running.
  const holding = React.useRef(new Set<string>())
  const refreshQueued = React.useRef(false)

  const load = React.useCallback(async (silent: boolean) => {
    const id = ++requestId.current
    try {
      const result = await getTasksV2({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      if (id !== requestId.current) return
      if (result.ok) {
        setData(result.data)
        setGone(new Set())
        setFailed(false)
        loadedAt.current = Date.now()
      } else if (!silent) {
        setFailed(true)
      }
    } catch {
      if (id === requestId.current && !silent) setFailed(true)
    }
  }, [])

  const retry = React.useCallback(() => {
    setFailed(false)
    setData(null)
    void Promise.resolve().then(() => load(false))
  }, [load])

  // Background reloads wait while any confirmation is open or held, so one never vanishes under the user.
  const refresh = React.useCallback(() => {
    if (timers.current.size > 0 || holding.current.size > 0) {
      refreshQueued.current = true
      return
    }
    refreshQueued.current = false
    void load(true)
  }, [load])

  React.useEffect(() => {
    void Promise.resolve().then(() => load(false))
    const pending = timers.current
    const counter = requestId
    return () => {
      counter.current++
      pending.forEach((t) => clearTimeout(t))
      pending.clear()
    }
  }, [load])

  // Reload quietly after a touchpoint is logged or undone.
  const seenVersion = React.useRef(quickLog.version)
  React.useEffect(() => {
    if (quickLog.version === seenVersion.current) return
    seenVersion.current = quickLog.version
    refresh()
  }, [quickLog.version, refresh])

  // Views stay mounted while hidden: refresh when Tasks comes back and the data is old.
  React.useEffect(() => {
    if (activeView !== "tasks") return
    if (loadedAt.current !== null && Date.now() - loadedAt.current > STALE_MS) refresh()
  }, [activeView, refresh])

  const startTimer = React.useCallback(
    (key: string) => {
      const old = timers.current.get(key)
      if (old) clearTimeout(old)
      timers.current.set(
        key,
        setTimeout(() => {
          timers.current.delete(key)
          flag(setGone, key, true)
          flag(setResolved, key, false)
          setDoneVersion((v) => v + 1)
          // The last confirmation to close reloads, so it never swaps rows under another one.
          if (timers.current.size === 0 && holding.current.size === 0) refresh()
        }, UNDO_WINDOW_MS)
      )
    },
    [refresh]
  )

  const onDone = React.useCallback(
    async (row: TaskRow) => {
      flag(setBusy, row.key, true)
      try {
        const result = await setDone(row, true)
        if (!result.ok) {
          toast.error(SAVE_FAILED)
        } else if (result.changed) {
          flag(setResolved, row.key, true)
          setAnnouncement(`Marked done. ${row.text}.`)
          startTimer(row.key)
        } else {
          toast("That one was already done.")
          refresh()
        }
      } catch {
        toast.error(SAVE_FAILED)
      } finally {
        flag(setBusy, row.key, false)
      }
    },
    [refresh, startTimer]
  )

  const onUndo = React.useCallback(
    async (row: TaskRow) => {
      const timer = timers.current.get(row.key)
      if (timer) clearTimeout(timer)
      timers.current.delete(row.key)
      holding.current.add(row.key)
      flag(setBusy, row.key, true)
      try {
        const result = await setDone(row, false)
        if (!result.ok) throw new Error("failed")
        holding.current.delete(row.key)
        flag(setResolved, row.key, false)
        setAnnouncement(`Undone. ${row.text}.`)
        setDoneVersion((v) => v + 1)
        if (refreshQueued.current) refresh()
      } catch {
        toast.error(UNDO_FAILED)
        holding.current.delete(row.key)
        startTimer(row.key)
      } finally {
        flag(setBusy, row.key, false)
      }
    },
    [refresh, startTimer]
  )

  const rows = React.useMemo(() => {
    if (!data) return []
    const items = [
      ...(data.followUps.ok ? data.followUps.data : EMPTY),
      ...(data.todos.ok ? data.todos.data : EMPTY),
    ]
    return buildTaskRows(
      items.filter((i) => !gone.has(i.key)),
      { today: data.today, people: data.people }
    )
  }, [data, gone])

  if (failed && !data) {
    return (
      <div
        data-testid="tasks-v2"
        className="mx-auto flex w-full max-w-[1208px] flex-col items-center gap-4 px-4 py-16 text-center md:px-10"
      >
        <p className="m-0 text-lg">Couldn&apos;t load Tasks.</p>
        <button type="button" onClick={retry} className={BTN_SECONDARY}>
          Try again
        </button>
      </div>
    )
  }
  if (!data) return <TasksSkeleton />

  const team = showTeam(data.teamSize)
  const filtered = filterTasks(rows, team ? filter : "everyone", data.userId)
  const groups = groupTasks(filtered)
  const counts = countTasks(filtered.filter((r) => !resolved.has(r.key)))
  const bothLoaded = data.followUps.ok && data.todos.ok
  const quickLogControl = { enabled: data.quickLog && quickLog.enabled, open: quickLog.open }

  const toggleGroup = (state: DueState) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(state)) next.delete(state)
      else next.add(state)
      return next
    })

  return (
    <div
      data-testid="tasks-v2"
      className="mx-auto flex w-full max-w-[1208px] flex-col gap-8 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
    >
      <div className="flex w-full max-w-[820px] flex-col gap-8">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <h1 className="m-0 text-[28px] leading-9 font-bold tracking-[-0.03em] sm:text-4xl sm:leading-[44px]">Tasks</h1>
          <button type="button" data-testid="tasks-add" onClick={() => setAddOpen(true)} className={BTN_PRIMARY}>
            Add a task
          </button>
        </div>

        {bothLoaded && (
          <ScoutLine size="summary" dot data-testid="tasks-summary">
            {tasksSummary(counts, data.today)}
          </ScoutLine>
        )}

        {team && (
          <div role="group" aria-label="Whose tasks" className="flex flex-wrap gap-2">
            {(
              [
                { id: "everyone", label: "Everyone" },
                { id: "mine", label: "Added by me" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                data-testid={`tasks-filter-${f.id}`}
                onClick={() => setFilter(f.id)}
                className={cn(
                  PILL,
                  filter === f.id
                    ? "border-indigo bg-indigo-soft text-indigo-text"
                    : "border-border-strong text-ink-2 hover:bg-surface-2"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}

        {!data.followUps.ok && (
          <div className="flex flex-wrap items-center gap-x-2">
            <p className="m-0 text-ink-2">Couldn&apos;t load the follow-ups about people.</p>
            <button type="button" onClick={refresh} className={BTN_TEXT}>
              Try again
            </button>
          </div>
        )}
        {!data.todos.ok && (
          <div className="flex flex-wrap items-center gap-x-2">
            <p className="m-0 text-ink-2">Couldn&apos;t load the to-dos.</p>
            <button type="button" onClick={refresh} className={BTN_TEXT}>
              Try again
            </button>
          </div>
        )}

        {bothLoaded && filtered.length === 0 && (
          <p className="m-0 rounded-[20px] bg-surface p-6 text-ink-2">
            {filter === "mine" && team && rows.length > 0
              ? "Nothing you added is waiting."
              : "Nothing is waiting. Add a task and it shows here."}
          </p>
        )}

        {groups.length > 0 && (
          <div className="flex flex-col gap-8">
            {groups.map((group) => (
              <TaskGroup
                key={group.state}
                group={group}
                expanded={expanded.has(group.state)}
                onToggle={() => toggleGroup(group.state)}
                resolved={resolved}
                busy={busy}
                team={team}
                quickLog={quickLogControl}
                onDone={(row) => void onDone(row)}
                onUndo={(row) => void onUndo(row)}
              />
            ))}
          </div>
        )}

        <DoneList today={data.today} timeZone={data.timeZone} version={doneVersion} onChanged={refresh} />
      </div>

      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <AddTaskDialog open={addOpen} onOpenChange={setAddOpen} todosAvailable={data.todosAvailable} onSaved={refresh} />
    </div>
  )
}
