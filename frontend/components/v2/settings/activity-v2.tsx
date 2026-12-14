"use client"

import * as React from "react"

import { getActivityV2, type ActivityV2 as ActivityResult } from "@/app/actions/settings-v2"
import { useAppShell } from "@/components/app-shell"
import { ACTIVITY_PAGE_SIZE } from "@/lib/settings-v2/activity"
import { isManager, roleOf } from "@/lib/settings-v2/nav"
import { PAGE_LINE, activityWhen, showingLine } from "@/lib/settings-v2/words"
import { cn } from "@/lib/utils"

import { BTN_SECONDARY, ErrorLine, INPUT, Initials, LABEL, ListSkeleton, PAGE, PageHeader, ROW } from "./shared"

const LOAD_FAILED = "Couldn't load the activity. Try again."
const EMPTY = "Nothing has been changed yet."
const EMPTY_FILTERED = "Nothing of this kind yet."
const LEFT = "Someone who has left"

type Query = { page: number; group: string }
type Ok = Extract<ActivityResult, { ok: true }>

/** Settings → Activity log: who changed what, newest first, 25 a page. */
export function ActivityV2() {
  const { role: rawRole } = useAppShell()
  const [query, setQuery] = React.useState<Query>({ page: 0, group: "" })
  const [status, setStatus] = React.useState<"loading" | "failed" | "ready">("loading")
  const [data, setData] = React.useState<Ok | null>(null)
  const latest = React.useRef(0)

  const run = React.useCallback((next: Query) => {
    const id = ++latest.current
    void getActivityV2({ page: next.page, group: next.group || null })
      .then((result) => {
        if (id !== latest.current) return
        if (result.ok) {
          setData(result)
          setStatus("ready")
        } else setStatus("failed")
      })
      .catch(() => {
        if (id === latest.current) setStatus("failed")
      })
  }, [])

  React.useEffect(() => {
    const requests = latest
    run({ page: 0, group: "" })
    // Leaving the page drops an answer still on its way.
    return () => {
      requests.current++
    }
  }, [run])

  function go(next: Query) {
    setQuery(next)
    setStatus("loading")
    run(next)
  }

  const everyone = data ? data.scope === "everyone" : isManager(roleOf(rawRole))
  const now = new Date()

  return (
    <div className={PAGE} data-testid="settings-activity">
      <PageHeader title="Activity log" line={everyone ? PAGE_LINE.activityManager : PAGE_LINE.activityMember} />

      {data && (
        <div className="flex flex-col gap-2">
          <label htmlFor="activity-group" className={LABEL}>
            Show
          </label>
          <select
            id="activity-group"
            className={cn(INPUT, "max-w-xs")}
            value={query.group}
            onChange={(event) => go({ page: 0, group: event.target.value })}
          >
            <option value="">Everything</option>
            {data.groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {status === "loading" && <ListSkeleton rows={6} label="Loading the activity" />}

      {status === "failed" && (
        <div className="flex flex-col items-start gap-3">
          <ErrorLine>{LOAD_FAILED}</ErrorLine>
          <button
            type="button"
            className={BTN_SECONDARY}
            onClick={() => {
              setStatus("loading")
              run(query)
            }}
          >
            Try again
          </button>
        </div>
      )}

      {status === "ready" && data && (
        <>
          {data.rows.length === 0 ? (
            <p className="m-0 text-ink-2">{query.group ? EMPTY_FILTERED : EMPTY}</p>
          ) : (
            <>
              <ol className="m-0 flex list-none flex-col p-0">
                {data.rows.map((row) => (
                  <li key={row.id} className={cn(ROW, "flex items-start gap-4")}>
                    <Initials name={row.who ?? ""} email="" />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className={row.who ? "font-semibold" : "text-ink-2"}>{row.who ?? LEFT}</span>
                      <span className="max-w-[62ch]">{row.sentence}</span>
                      <span className="text-sm leading-5 text-ink-2">{activityWhen(row.at, now)}</span>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="m-0 text-ink-2">{showingLine(data.page, ACTIVITY_PAGE_SIZE, data.total)}</p>
                <div className="flex gap-3">
                  <button
                    type="button"
                    className={BTN_SECONDARY}
                    disabled={data.page <= 0}
                    onClick={() => go({ ...query, page: data.page - 1 })}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className={BTN_SECONDARY}
                    disabled={(data.page + 1) * ACTIVITY_PAGE_SIZE >= data.total}
                    onClick={() => go({ ...query, page: data.page + 1 })}
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
