"use client"

import * as React from "react"

import { getHomeV2, type HomeV2Data } from "@/app/actions/home"
import { useAppShell } from "@/components/app-shell"
import { useCommandMenu } from "@/components/command-menu"
import { useNav } from "@/components/nav-context"
import { useQuickLog } from "@/components/touchpoints/quick-log"
import { GivingCard } from "@/components/v2/home/giving-card"
import { HomeGreeting } from "@/components/v2/home/home-greeting"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { HomeSkeleton } from "@/components/v2/home/home-skeleton"
import { MovedPanel } from "@/components/v2/home/moved-panel"
import { NeedsYouList } from "@/components/v2/home/needs-you-list"
import { RecentGiftsCard } from "@/components/v2/home/recent-gifts-card"
import { SetupChecklist } from "@/components/v2/home/setup-checklist"
import { WeekPanels } from "@/components/v2/home/week-panels"
import { buildSetupChecklist, shouldShowSetup } from "@/lib/home/setup"
import type { NeedRow } from "@/lib/home/types"

const UNDO_WINDOW_MS = 8000
const STALE_MS = 60_000

/** The Experience v2 Home screen: who needs you, what the team did, what arrived, how giving is pacing. */
export function HomeV2() {
  const { activeView, setActiveView } = useNav()
  const { setOpen: openCapture } = useCommandMenu()
  const quickLog = useQuickLog()
  const { openFeedback } = useAppShell()
  const [data, setData] = React.useState<HomeV2Data | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [resolved, setResolved] = React.useState<ReadonlySet<string>>(new Set())

  const requestId = React.useRef(0)
  const loadedAt = React.useRef<number | null>(null)
  const timers = React.useRef(new Map<string, ReturnType<typeof setTimeout>>())
  // Rows whose Undo is in flight: still on screen as a confirmation, but no timer running.
  const holding = React.useRef(new Set<string>())
  const refreshQueued = React.useRef(false)
  const [announcement, setAnnouncement] = React.useState("")

  const load = React.useCallback(async (silent: boolean) => {
    const id = ++requestId.current
    try {
      const result = await getHomeV2({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      if (id !== requestId.current) return
      if (result.ok) {
        setData(result.data)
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

  // Views stay mounted while hidden: refresh when Home comes back and the data is old.
  React.useEffect(() => {
    if (activeView !== "dashboard") return
    if (loadedAt.current !== null && Date.now() - loadedAt.current > STALE_MS) refresh()
  }, [activeView, refresh])

  const onResolve = React.useCallback(
    (row: NeedRow) => {
      setResolved((prev) => new Set(prev).add(row.key))
      setAnnouncement(
        `${row.reason === "thank_them" ? "Marked as thanked." : "Marked done."} ${row.name}.`
      )
      const timers_ = timers.current
      const existing = timers_.get(row.key)
      if (existing) clearTimeout(existing)
      timers_.set(
        row.key,
        setTimeout(() => {
          timers_.delete(row.key)
          setResolved((prev) => {
            const next = new Set(prev)
            next.delete(row.key)
            return next
          })
          // The last confirmation to close reloads, so it never swaps rows under another one.
          if (timers_.size === 0 && holding.current.size === 0) refresh()
        }, UNDO_WINDOW_MS)
      )
    },
    [refresh]
  )

  // Undo was clicked: stop the clock, keep the confirmation up until the server answers.
  const onHold = React.useCallback((row: NeedRow) => {
    const timer = timers.current.get(row.key)
    if (timer) clearTimeout(timer)
    timers.current.delete(row.key)
    holding.current.add(row.key)
  }, [])

  const onUndo = React.useCallback(
    (row: NeedRow) => {
      const timer = timers.current.get(row.key)
      if (timer) clearTimeout(timer)
      timers.current.delete(row.key)
      holding.current.delete(row.key)
      setResolved((prev) => {
        const next = new Set(prev)
        next.delete(row.key)
        return next
      })
      setAnnouncement(`Undone. ${row.name}.`)
      if (refreshQueued.current) refresh()
    },
    [refresh]
  )

  const onUndoFailed = React.useCallback(
    (row: NeedRow) => {
      holding.current.delete(row.key)
      onResolve(row)
    },
    [onResolve]
  )

  if (failed && !data) {
    return (
      <div
        data-testid="home-v2"
        className="mx-auto flex w-full max-w-[1208px] flex-col items-center gap-4 px-4 py-16 text-center md:px-10"
      >
        <p className="m-0 text-lg">Couldn&apos;t load Home.</p>
        <button type="button" onClick={retry} className={BTN_SECONDARY}>
          Try again
        </button>
      </div>
    )
  }
  if (!data) return <HomeSkeleton />

  const needsYou = data.needsYou.ok ? data.needsYou.data : null
  const count = needsYou ? needsYou.rows.length : null
  const setup = data.setup
  const hasPeople = setup ? setup.progress.hasPeople : null
  const quickLogOn = data.features.quickLog && quickLog.enabled

  return (
    <div
      data-testid="home-v2"
      className="mx-auto flex w-full max-w-[1208px] flex-col gap-10 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
    >
      <HomeGreeting firstName={data.firstName} hour={data.hour} today={data.today} count={count} hasPeople={hasPeople} />
      {/* Never both: an organisation still getting set up has nothing that moved. */}
      {data.moved && !(setup && shouldShowSetup(setup.progress)) && (
        <MovedPanel
          orgId={data.moved.orgId}
          onOpenView={setActiveView}
          onOpenCapture={() => openCapture(true)}
          onOpenFeedback={openFeedback}
        />
      )}
      {setup && shouldShowSetup(setup.progress) && (
        <SetupChecklist
          checklist={buildSetupChecklist(setup.progress, {
            canConnectQuickBooks: setup.canConnectQuickBooks,
            quickLog: quickLogOn,
          })}
          orgId={setup.orgId}
          onLogTouchpoint={() => quickLog.open()}
          onCapture={() => openCapture(true)}
          onOpenDonors={() => setActiveView("donor-crm")}
        />
      )}
      <div className="flex flex-wrap items-start gap-10">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-10">
          <div className="flex flex-col gap-2">
            <NeedsYouList
              needsYou={needsYou}
              resolved={resolved}
              quickLog={{ enabled: quickLogOn, open: quickLog.open }}
              onResolve={onResolve}
              onUndo={onUndo}
              onHold={onHold}
              onUndoFailed={onUndoFailed}
              onStale={refresh}
              announcement={announcement}
              onRetry={refresh}
              hasPeople={hasPeople}
            />
            {data.todosDue > 0 && (
              <p
                data-testid="home-todos-due"
                className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-ink-2"
              >
                <span>
                  {data.todosDue === 1 ? "1 to-do is due too." : `${data.todosDue} to-dos are due too.`}
                </span>
                <button type="button" onClick={() => setActiveView("tasks")} className={BTN_TEXT}>
                  See tasks
                </button>
              </p>
            )}
          </div>
          <WeekPanels panels={data.touchpoints.ok ? data.touchpoints.data : null} onRetry={refresh} />
        </div>
        <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-6">
          <RecentGiftsCard
            gifts={data.gifts.ok ? data.gifts.data : null}
            onRetry={refresh}
            quickBooksConnected={setup ? setup.progress.hasQuickBooks : null}
            canConnectQuickBooks={setup?.canConnectQuickBooks ?? false}
          />
          {data.giving !== null && (
            <GivingCard giving={data.giving.ok ? data.giving.data : null} onRetry={refresh} />
          )}
        </div>
      </div>
    </div>
  )
}
