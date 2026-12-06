"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { getConnectionsV2 } from "@/app/actions/connections"
import { resetOnboarding } from "@/app/actions/onboarding"
import { ConnectionsSkeleton } from "@/components/v2/connections/connections-skeleton"
import { ExportSection } from "@/components/v2/connections/export-section"
import { GiftsPicture } from "@/components/v2/connections/gifts-picture"
import { PluggedInList } from "@/components/v2/connections/plugged-in-list"
import type { PanelId, PrimaryAction } from "@/components/v2/connections/shared"
import { SpreadsheetSection } from "@/components/v2/connections/spreadsheet-section"
import { useGmail } from "@/components/v2/connections/use-gmail"
import { useQuickBooks } from "@/components/v2/connections/use-quickbooks"
import { useReturnMessages } from "@/components/v2/connections/use-return-messages"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { ScoutLine } from "@/components/v2/scout-line"
import { buildPicture } from "@/lib/connections/arrivals"
import { scoutSummary } from "@/lib/connections/scout"
import { quickBooksState } from "@/lib/connections/state"
import type { ConnectionsV2Data } from "@/lib/connections/service"

const WRAP = "mx-auto flex w-full max-w-[1208px] flex-col gap-10 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"

/** The v2 Connections screen: is everything flowing, what is plugged in, and the way out. */
export default function ConnectionsV2() {
  const router = useRouter()
  const [data, setData] = React.useState<ConnectionsV2Data | null>(null)
  const [failed, setFailed] = React.useState<false | "retry" | "final">(false)
  // undefined = nobody has opened or closed a panel yet, so the page chooses (see `openPanel` below).
  const [open, setOpen] = React.useState<PanelId | null | undefined>(undefined)
  const [connectError, setConnectError] = React.useState<string | null>(null)
  const [resettingTour, setResettingTour] = React.useState(false)
  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    try {
      const result = await getConnectionsV2({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      if (id !== requestId.current) return
      if (result.ok) {
        setData(result.data)
        setFailed(false)
      } else {
        // Not signed in, or v2 is off: trying again can never succeed.
        setFailed(result.reason === "unauthorized" || result.reason === "disabled" ? "final" : "retry")
      }
    } catch {
      if (id !== requestId.current) return
      setFailed("retry")
    }
  }, [])

  const retry = React.useCallback(() => {
    setFailed(false)
    setData(null)
    void Promise.resolve().then(load)
  }, [load])

  const reload = React.useCallback(() => {
    void load()
  }, [load])

  React.useEffect(() => {
    void Promise.resolve().then(load)
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [load])

  const qb = useQuickBooks(reload)
  const gmail = useGmail(reload)

  useReturnMessages({
    onQuickBooksConnected: () => {
      setOpen("quickbooks")
      void qb.reloadStatus()
      void qb.runSync({ full: true, postConnect: true })
    },
    onQuickBooksError: (reason) => {
      setConnectError(reason)
      setOpen("quickbooks")
    },
    onGmailConnected: () => {
      void gmail.reloadStatus()
    },
  })

  async function replayTour() {
    setResettingTour(true)
    try {
      const res = await resetOnboarding()
      if (!res.success) {
        toast.error(res.error ?? "Could not reopen the tour.")
        return
      }
      toast.success("Reopening the tour…")
      router.push("/dashboard")
      router.refresh()
    } finally {
      setResettingTour(false)
    }
  }

  if (failed && !data) {
    return (
      <div
        data-testid="connections-v2"
        className="mx-auto flex w-full max-w-[1208px] flex-col items-center gap-4 px-4 py-16 text-center md:px-10"
      >
        <p className="m-0 text-lg">Couldn&apos;t load this.</p>
        {failed === "retry" && (
          <button type="button" onClick={retry} className={BTN_SECONDARY}>
            Try again
          </button>
        )}
      </div>
    )
  }
  if (!data) return <ConnectionsSkeleton />

  const now = new Date(data.now)
  const arrivals = data.arrivals.ok ? data.arrivals.data : null
  const qbStatus = qb.status.phase === "ready" ? qb.status.value : null
  const qbState = qbStatus ? quickBooksState(qbStatus, now) : null
  const canManage = qbStatus?.canManage ?? false

  // A connection that needs reconnecting opens its own panel, so the way to fix it is on screen at once.
  const openPanel: PanelId | null = open === undefined ? (qbState?.kind === "reconnect" ? "quickbooks" : null) : open

  const changePanel = (panel: PanelId | null) => {
    if (openPanel === "quickbooks" && panel !== "quickbooks") qb.clearSync()
    setOpen(panel)
  }

  let primary: PrimaryAction = null
  if (qbState?.kind === "reconnect" && canManage) primary = "reconnect-quickbooks"
  else if (qbState?.kind === "off" && canManage) primary = "connect-quickbooks"

  return (
    <div data-testid="connections-v2" className={WRAP}>
      <header className="flex flex-col gap-4">
        <h1 className="m-0 text-[28px] leading-9 font-bold sm:text-4xl sm:leading-[44px]">Connections</h1>
        {qb.status.phase === "loading" && (
          <div className="h-16 w-full max-w-[640px] animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none" />
        )}
        {qbState && qbStatus && (
          <ScoutLine dot size="summary" data-testid="connections-summary">
            {scoutSummary({ qb: qbState, arrivals, now, timeZone: data.timeZone })}
          </ScoutLine>
        )}
      </header>

      {qbState && qbStatus && (
        <div className="flex flex-col gap-4">
          <GiftsPicture
            picture={buildPicture({ qb: qbState, lastSyncedAt: qbStatus.lastSyncedAt, arrivals })}
            now={now}
            timeZone={data.timeZone}
            canManage={canManage}
            primary={primary}
          />
          {!data.arrivals.ok && <SectionError onRetry={reload} />}
        </div>
      )}

      <section aria-labelledby="connections-plugged-in" className="flex flex-col gap-4">
        <h2 id="connections-plugged-in" className="m-0 text-xl leading-7 font-bold">
          What is plugged in
        </h2>
        <PluggedInList
          now={now}
          timeZone={data.timeZone}
          qb={qb}
          gmail={gmail}
          arrivals={arrivals}
          groupEmail={data.groupEmail}
          open={openPanel}
          onOpenChange={changePanel}
          connectError={connectError}
          onRetryGroupEmail={reload}
        />
        <p className="m-0 max-w-[62ch] text-ink-2">
          Gifts from Stripe or a giving page reach Vantage once they are recorded in QuickBooks.
        </p>
      </section>

      <SpreadsheetSection
        lastAddedAt={arrivals?.bySource.csv_import.lastAddedAt ?? null}
        now={now}
        timeZone={data.timeZone}
        onClosed={reload}
      />

      <ExportSection userEmail={data.userEmail} />

      <footer>
        <button type="button" className={BTN_TEXT} disabled={resettingTour} onClick={() => void replayTour()}>
          Replay the welcome tour
        </button>
      </footer>
    </div>
  )
}
