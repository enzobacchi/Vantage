"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import { toast } from "sonner"

import { getCampaignsV2 } from "@/app/actions/campaigns"
import { useQuickLog } from "@/components/touchpoints/quick-log"
import { CampaignDialog } from "@/components/v2/campaigns/campaign-dialog"
import { CampaignsSkeleton } from "@/components/v2/campaigns/campaigns-skeleton"
import { LeadCard } from "@/components/v2/campaigns/lead-card"
import { NoGoalList } from "@/components/v2/campaigns/no-goal-list"
import { OtherCampaigns } from "@/components/v2/campaigns/other-campaigns"
import { PriorYearList } from "@/components/v2/campaigns/prior-year-list"
import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { cardParts, headerLine, noGoalYet, otherCampaigns, pickLead } from "@/lib/campaigns/status"
import type { Campaign, CampaignsData } from "@/lib/campaigns/types"
import { isDonorId } from "@/lib/donors-list/format"

const STALE_MS = 60_000
const SETUP_MESSAGE = "Campaigns are being set up. Try again in a few minutes."

type Failure = "setup" | "error"
type DialogState = { mode: "new" } | { mode: "edit"; campaign: Campaign } | null

/** The v2 Campaigns screen: each campaign against its goal, Scout's pace line, and who gave last year. */
export function CampaignsV2() {
  const quickLog = useQuickLog()
  const asked = useSearchParams().get("campaign")
  const campaignParam = asked && isDonorId(asked) ? asked : null

  const [data, setData] = React.useState<CampaignsData | null>(null)
  const [failure, setFailure] = React.useState<Failure | null>(null)
  // The window stays mounted and is opened and closed, so focus goes back to the button that opened it.
  const [dialog, setDialogTarget] = React.useState<DialogState>(null)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const setDialog = React.useCallback((next: DialogState) => {
    if (next) setDialogTarget(next)
    setDialogOpen(next !== null)
  }, [])
  /** A quiet reload failed: the chart and the last-year list of a newly opened campaign say so. */
  const [quietFailed, setQuietFailed] = React.useState(false)

  const requestId = React.useRef(0)
  const loadedAt = React.useRef<number | null>(null)
  const paramRef = React.useRef<string | null>(campaignParam)
  const headingRef = React.useRef<HTMLHeadingElement>(null)

  const load = React.useCallback(async (silent: boolean) => {
    const id = ++requestId.current
    try {
      const result = await getCampaignsV2({
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        campaignId: paramRef.current ?? undefined,
      })
      if (id !== requestId.current) return
      if (result.ok) {
        setData(result.data)
        setFailure(null)
        setQuietFailed(false)
        loadedAt.current = Date.now()
      } else if (silent) {
        setQuietFailed(true)
      } else {
        setFailure(result.reason === "setup" ? "setup" : "error")
      }
    } catch {
      if (id !== requestId.current) return
      if (silent) setQuietFailed(true)
      else setFailure("error")
    }
  }, [])

  const retry = React.useCallback(() => {
    setFailure(null)
    setData(null)
    loadedAt.current = null
    void Promise.resolve().then(() => load(false))
  }, [load])

  const refresh = React.useCallback(() => {
    setQuietFailed(false)
    void load(true)
  }, [load])

  // First load, and a quiet reload whenever the campaign in the address changes.
  React.useEffect(() => {
    paramRef.current = campaignParam
    const quiet = loadedAt.current !== null
    // The first load reports a failure on the page; a later one only in the sections it was for.
    void Promise.resolve().then(() => load(quiet))
    if (quiet) headingRef.current?.focus()
  }, [campaignParam, load])

  React.useEffect(() => {
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [])

  // After a touchpoint is logged or undone.
  const seenVersion = React.useRef(quickLog.version)
  React.useEffect(() => {
    if (quickLog.version === seenVersion.current) return
    seenVersion.current = quickLog.version
    refresh()
  }, [quickLog.version, refresh])

  // When the tab is returned to after a minute away.
  React.useEffect(() => {
    function onVisible() {
      if (document.visibilityState !== "visible") return
      if (loadedAt.current !== null && Date.now() - loadedAt.current > STALE_MS) refresh()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [refresh])

  const open = React.useCallback((id: string) => {
    if (id === paramRef.current) {
      headingRef.current?.focus()
      return
    }
    // `null`, not `window.history.state`: Next then tells useSearchParams, and Back returns here.
    window.history.pushState(null, "", `/dashboard/campaigns?campaign=${id}`)
  }, [])

  const onSaved = React.useCallback(
    (result: { id: string; name: string; created: boolean }) => {
      setDialog(null)
      toast.success(`${result.created ? "Started" : "Saved"} ${result.name}`)
      if (result.created) open(result.id)
      else refresh()
    },
    [open, refresh, setDialog]
  )

  if (failure && !data) {
    return (
      <div
        data-testid="campaigns-v2"
        className="mx-auto flex w-full max-w-[1208px] flex-col items-center gap-4 px-4 py-16 text-center md:px-10"
      >
        <p className="m-0 text-lg">{failure === "setup" ? SETUP_MESSAGE : "Couldn't load this."}</p>
        <button type="button" onClick={retry} className={BTN_SECONDARY}>
          Try again
        </button>
      </div>
    )
  }
  if (!data) return <CampaignsSkeleton />

  const { today, campaigns, features } = data
  const empty = campaigns.length === 0
  const leadId = pickLead(campaigns, today, campaignParam)
  const lead = campaigns.find((c) => c.id === leadId) ?? null
  const settled = leadId === data.leadId
  const parts = lead ? cardParts(lead, today) : null
  // Until the answer for a newly opened campaign arrives, its sections wait (or say the reload failed).
  const waiting = quietFailed ? ({ ok: false } as const) : "pending"
  const days = !lead || !parts ? null : settled ? data.days : parts.needsDays ? waiting : null
  const priorYear = !lead || !parts ? null : settled ? data.priorYear : parts.priorYear ? waiting : null
  const others = otherCampaigns(campaigns, leadId, today)
  const noGoal = noGoalYet(campaigns)
  const line = headerLine(campaigns, today)

  return (
    <div
      data-testid="campaigns-v2"
      className="mx-auto flex w-full max-w-[1208px] flex-col gap-10 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
    >
      {empty ? (
        <section aria-labelledby="campaigns-heading" className="flex flex-col items-start gap-4">
          <h1 id="campaigns-heading" className="m-0 text-[28px] leading-9 font-bold sm:text-4xl sm:leading-[44px]">
            Campaigns
          </h1>
          <div className="flex flex-col gap-1">
            <p className="m-0 text-xl leading-7 font-bold">No campaigns yet.</p>
            <p className="m-0 max-w-[58ch] text-ink-2">
              Start one with a name. Add a goal and dates and Scout will tell you how the pace looks.
            </p>
          </div>
          <button type="button" onClick={() => setDialog({ mode: "new" })} className={BTN_PRIMARY}>
            Start a campaign
          </button>
        </section>
      ) : (
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 id="campaigns-heading" className="m-0 text-[28px] leading-9 font-bold sm:text-4xl sm:leading-[44px]">
              Campaigns
            </h1>
            {line && <p className="m-0 text-ink-2">{line}</p>}
          </div>
          <button type="button" onClick={() => setDialog({ mode: "new" })} className={BTN_SECONDARY}>
            Start a campaign
          </button>
        </header>
      )}

      {lead && (
        <LeadCard
          campaign={lead}
          today={today}
          days={days}
          onEdit={() => setDialog({ mode: "edit", campaign: lead })}
          onRetry={refresh}
          headingRef={headingRef}
        />
      )}
      {lead && priorYear !== null && (
        <PriorYearList
          key={lead.id}
          campaignId={lead.id}
          list={priorYear}
          features={features}
          today={today}
          onRetry={refresh}
        />
      )}
      {others.length > 0 && <OtherCampaigns campaigns={others} today={today} onOpen={open} />}
      {noGoal.length > 0 && (
        <NoGoalList campaigns={noGoal} today={today} onSetGoal={(c) => setDialog({ mode: "edit", campaign: c })} />
      )}

      {dialog && (
        <CampaignDialog
          open={dialogOpen}
          campaign={dialog.mode === "edit" ? dialog.campaign : null}
          onClose={() => setDialog(null)}
          onSaved={onSaved}
        />
      )}
    </div>
  )
}
