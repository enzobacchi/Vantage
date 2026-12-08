"use client"

import * as React from "react"
import Link from "next/link"
import { toast } from "sonner"

import { getDoneTasksV2, setTodoDone } from "@/app/actions/tasks"
import { setTaskDone } from "@/app/actions/home"
import { BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { longDate } from "@/lib/donor-profile/format"
import type { DoneItem } from "@/lib/tasks/types"
import { cn } from "@/lib/utils"

interface DoneState {
  items: DoneItem[]
  total: number
}

interface DoneListProps {
  today: string
  timeZone: string
  /** Bumped when a task was marked done, so an open list reloads. */
  version: number
  /** A task was marked not done here: reload the open list. */
  onChanged: () => void
}

function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

export function DoneList({ today, timeZone, version, onChanged }: DoneListProps) {
  const [open, setOpen] = React.useState(false)
  const [state, setState] = React.useState<DoneState | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [busy, setBusy] = React.useState<ReadonlySet<string>>(new Set())
  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    try {
      const result = await getDoneTasksV2({ timeZone })
      if (id !== requestId.current) return
      if (result.ok) {
        setState({ items: result.items, total: result.total })
        setFailed(false)
      } else {
        setFailed(true)
      }
    } catch {
      if (id === requestId.current) setFailed(true)
    }
  }, [timeZone])

  React.useEffect(() => {
    if (!open) return
    void Promise.resolve().then(load)
  }, [open, version, load])

  React.useEffect(() => {
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [])

  const retry = () => {
    setFailed(false)
    setState(null)
    void load()
  }

  async function notDone(item: DoneItem) {
    setBusy((prev) => new Set(prev).add(item.key))
    try {
      const result =
        item.kind === "todo"
          ? await setTodoDone({ todoId: item.id, done: false })
          : await setTaskDone({ taskId: item.id, done: false })
      if (!result.ok) {
        toast.error("Couldn't undo that. Try again.")
      } else {
        await load()
        onChanged()
      }
    } catch {
      toast.error("Couldn't undo that. Try again.")
    } finally {
      setBusy((prev) => {
        const next = new Set(prev)
        next.delete(item.key)
        return next
      })
    }
  }

  let body: React.ReactNode = null
  if (open) {
    if (failed) {
      body = <SectionError onRetry={retry} />
    } else if (!state) {
      body = (
        <div aria-busy="true" className="flex flex-col gap-3">
          <span className="sr-only">Loading done tasks</span>
          {[0, 1, 2].map((i) => (
            <Block key={i} className="h-12 w-full" />
          ))}
        </div>
      )
    } else if (state.items.length === 0) {
      body = <p className="m-0 text-ink-2">Nothing has been marked done yet.</p>
    } else {
      body = (
        <>
          <ul className="m-0 flex list-none flex-col border-b border-border p-0">
            {state.items.map((item) => (
              <li
                key={item.key}
                data-testid="done-row"
                className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border py-3"
              >
                <div className="min-w-0 flex-[1_1_240px]">
                  <p className="m-0 break-words text-ink-2">{item.text}</p>
                  <p className="m-0 flex flex-wrap items-center text-sm leading-5 text-ink-2">
                    {item.donor ? (
                      <Link
                        prefetch={false}
                        href={`/dashboard/donors/${item.donor.id}`}
                        className={cn(LINK_FOCUS, "inline-flex min-h-11 items-center text-indigo-text hover:underline")}
                      >
                        {item.donor.name}
                      </Link>
                    ) : (
                      <span>To-do</span>
                    )}
                    <span aria-hidden="true" className="px-1.5">
                      ·
                    </span>
                    <span>
                      {item.kind === "todo" && item.doneDay
                        ? `Done ${longDate(item.doneDay, today)}`
                        : `Was due ${longDate(item.dueDay, today)}`}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="done-undo"
                  aria-label={`Mark not done: ${item.text}`}
                  disabled={busy.has(item.key)}
                  onClick={() => void notDone(item)}
                  className={BTN_TEXT}
                >
                  Not done
                </button>
              </li>
            ))}
          </ul>
          {state.total > state.items.length && (
            <p className="m-0 text-sm text-ink-2 tabular-nums">
              Showing {state.items.length} of {state.total}.
            </p>
          )}
        </>
      )
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <div>
        <button
          type="button"
          data-testid="tasks-show-done"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className={BTN_TEXT}
        >
          {open ? "Hide done" : "Show done"}
        </button>
      </div>
      {body}
    </section>
  )
}
