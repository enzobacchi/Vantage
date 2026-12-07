"use client"

import * as React from "react"
import { Plus } from "lucide-react"
import { toast } from "sonner"

import { getMeterForDonor } from "@/app/actions/meter"
import { getMajorGiftsV2, type MajorGiftsV2Data } from "@/app/actions/major-gifts"
import { RecordAskDialog, type RecordAskProps } from "@/components/meter/record-ask-dialog"
import { useQuickLog } from "@/components/touchpoints/quick-log"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { AskDialog, type AskDone, type AskTarget } from "@/components/v2/major-gifts/ask-dialog"
import { AsksCard } from "@/components/v2/major-gifts/asks-card"
import { MajorGiftsSkeleton } from "@/components/v2/major-gifts/major-gifts-skeleton"
import { OwnerPills, firstNameOf } from "@/components/v2/major-gifts/owner-pills"
import { PeopleGroup } from "@/components/v2/major-gifts/people-group"
import { PortfoliosPanel } from "@/components/v2/major-gifts/portfolios-panel"
import { ReadyCards } from "@/components/v2/major-gifts/ready-cards"
import { RulesDialog } from "@/components/v2/major-gifts/rules-dialog"
import { PointsButton } from "@/components/v2/frame-extras/points-button"
import { MeterChoiceDialog } from "@/components/v2/meter-toggle/meter-choice-dialog"
import { ScoutLine } from "@/components/v2/scout-line"
import { shouldOfferRecordAsk, summariseAsks } from "@/lib/major-gifts/asks"
import {
  OUT_OF_TOUCH_DAYS,
  buildGroups,
  filterByOwner,
  parseOwnerParam,
  portfolios,
  showOwnerPills,
} from "@/lib/major-gifts/rules"
import { summaryLine } from "@/lib/major-gifts/scout"
import type { GroupKey, PersonRow } from "@/lib/major-gifts/types"
import { meterStatus } from "@/lib/meter/rules"

const STALE_AFTER_MS = 60_000
/** The first cycle starts at the epoch (the same literal `lib/meter/service.ts` keeps private). */
const FIRST_CYCLE_START = "1970-01-01T00:00:00.000Z"
const OWNER_PARAM = "owner"

const COLUMN =
  "mx-auto flex w-full min-w-0 max-w-[1440px] flex-col gap-7 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"

type RecordPrompt = Pick<RecordAskProps, "donorId" | "donorName" | "meter" | "opportunity">

/** Writes the pill to the address without a navigation; no value removes it. */
function writeOwnerParam(owner: string | null) {
  const url = new URL(window.location.href)
  if (owner === null) url.searchParams.delete(OWNER_PARAM)
  else url.searchParams.set(OWNER_PARAM, owner)
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`)
}

const GROUPS: Array<{ key: Exclude<GroupKey, "ready">; title: string; hint: string }> = [
  { key: "close", title: "Getting close", hint: "One or two touchpoints away" },
  { key: "building", title: "Building", hint: "Early in the relationship" },
  { key: "in_touch", title: "In touch", hint: `A touchpoint in the last ${OUT_OF_TOUCH_DAYS} days` },
  { key: "out_of_touch", title: "Out of touch", hint: `No touchpoint in ${OUT_OF_TOUCH_DAYS} days` },
]

/** The Experience v2 Major gifts screen. */
export function MajorGiftsV2() {
  const quickLog = useQuickLog()

  const [data, setData] = React.useState<MajorGiftsV2Data | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [ownerChoice, setOwnerChoice] = React.useState<string | null>(null)
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(new Set())
  const [askTarget, setAskTarget] = React.useState<AskTarget | null>(null)
  const [rulesOpen, setRulesOpen] = React.useState(false)
  const [meterChoiceOpen, setMeterChoiceOpen] = React.useState(false)
  const [recordPrompt, setRecordPrompt] = React.useState<RecordPrompt | null>(null)

  const requestId = React.useRef(0)
  const hasData = React.useRef(false)
  const loadedAt = React.useRef<number | null>(null)
  const ownerRead = React.useRef(false)

  // ── Loading ───────────────────────────────────────────────────────────────

  /** Resolves to false when the page could not be read (a newer request taking over counts as read). */
  const load = React.useCallback(async (silent: boolean): Promise<boolean> => {
    const id = ++requestId.current
    // With nothing on screen yet there is nothing to keep: show the failure.
    const quiet = silent && hasData.current
    try {
      const result = await getMajorGiftsV2({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      if (id !== requestId.current) return true
      if (!result.ok) {
        if (!quiet) setFailed(true)
        return false
      }
      const next = result.data
      if (!ownerRead.current) {
        ownerRead.current = true
        const raw = new URLSearchParams(window.location.search).get(OWNER_PARAM)
        if (raw !== null) {
          const valid = showOwnerPills(next.team) ? parseOwnerParam(raw, next.team) : null
          setOwnerChoice(valid)
          // Anything that is not a current team member's id is removed from the address.
          if (valid === null) writeOwnerParam(null)
        }
      }
      hasData.current = true
      loadedAt.current = Date.now()
      setData(next)
      setFailed(false)
      return true
    } catch {
      if (id !== requestId.current) return true
      if (!quiet) setFailed(true)
      return false
    }
  }, [])

  /** After a save: the change is in, so say so if the page on screen could not be brought up to date. */
  const reloadAfterSave = React.useCallback(async () => {
    if (!(await load(true))) toast.error("Saved, but the page couldn't refresh. Reload to see it.")
  }, [load])

  const reload = React.useCallback(() => load(true), [load])

  const retry = React.useCallback(() => {
    setFailed(false)
    void load(false)
  }, [load])

  /** Try again on one section that failed while the rest is on screen. */
  const retrySection = React.useCallback(async () => {
    if (!(await load(true))) toast.error("Couldn't load this. Try again.")
  }, [load])

  React.useEffect(() => {
    void Promise.resolve().then(() => load(false))
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [load])

  // After a touchpoint is logged or undone.
  const seenVersion = React.useRef(quickLog.version)
  React.useEffect(() => {
    if (quickLog.version === seenVersion.current) return
    seenVersion.current = quickLog.version
    void reload()
  }, [quickLog.version, reload])

  // Coming back to the tab after a minute away reads the page again.
  React.useEffect(() => {
    function onVisible() {
      if (document.visibilityState !== "visible") return
      const at = loadedAt.current
      if (at !== null && Date.now() - at > STALE_AFTER_MS) void reload()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [reload])

  // ── What shows ────────────────────────────────────────────────────────────

  const meterOn = data?.features.meter ?? false
  const team = React.useMemo(() => data?.team ?? [], [data])
  const pillsOn = showOwnerPills(team)
  // The pill is checked against the current team on every render: a member who has gone is Everyone.
  const owner = pillsOn ? parseOwnerParam(ownerChoice, team) : null

  const peopleData = data?.people.ok ? data.people.data : null
  const allRows = React.useMemo(() => peopleData?.rows ?? [], [peopleData])
  const asksList = data?.asks.ok ? data.asks.data : null

  const view = React.useMemo(() => {
    if (!data) return null
    const rows = filterByOwner(allRows, owner)
    const groups = buildGroups(rows, data.today, { meterOn })
    const asks = summariseAsks(filterByOwner(asksList ?? [], owner), data.fiscalYear)
    const lines = pillsOn && data.week.ok ? portfolios(allRows, team, data.week.data, data.today, { meterOn }) : null
    return { rows, groups, asks, portfolios: lines }
  }, [data, allRows, asksList, owner, meterOn, pillsOn, team])

  function pickOwner(next: string | null) {
    setOwnerChoice(next)
    writeOwnerParam(next)
  }

  const expand = (key: string) => setExpanded((prev) => new Set(prev).add(key))

  // ── Windows ───────────────────────────────────────────────────────────────

  /** The meter the record-ask window needs: from the page when the person is on it, else asked for. */
  async function meterFor(donorId: string): Promise<RecordPrompt["meter"] | "no-meter" | null> {
    const row = allRows.find((r) => r.id === donorId)
    if (row?.meter) {
      const cycleStartedAt = row.meter.cycleStartedAt ?? FIRST_CYCLE_START
      return {
        status: meterStatus({ capacity: row.meter.capacity, carriedPoints: 0, cycleStartedAt }, row.meter.fill),
        cycleStartedAt,
      }
    }
    try {
      const result = await getMeterForDonor(donorId)
      if (!result.enabled) return meterOn ? "no-meter" : null
      if (!result.ok) return null
      return result.meter
    } catch {
      return null
    }
  }

  async function recordAskFor(donorId: string, donorName: string, opportunity?: RecordPrompt["opportunity"]) {
    const meter = await meterFor(donorId)
    if (meter === "no-meter") {
      // Only people with a meter can have an ask recorded against it.
      if (!opportunity) toast.error(`${donorName} has no meter. Switch it on from their profile first.`)
      return
    }
    if (!meter) {
      // The offer after closing an ask is optional; a button press is not.
      if (!opportunity) toast.error("Couldn't open that. Try again.")
      return
    }
    setRecordPrompt({ donorId, donorName, meter, opportunity })
  }

  function planAsk(p: PersonRow) {
    if (p.openAskId) {
      const ask = asksList?.find((a) => a.id === p.openAskId)
      if (!ask) {
        toast.error("Couldn't load that ask. Try again.")
        return
      }
      setAskTarget({ mode: "edit", ask })
    } else {
      setAskTarget({ mode: "add", donor: { id: p.id, name: p.name } })
    }
  }

  function askDone(done: AskDone) {
    if (done.kind === "gone") toast("That ask is no longer there.")
    else toast(done.kind === "deleted" ? "Ask deleted" : "Ask saved")
    void reloadAfterSave()
    if (done.kind === "saved" && done.from !== null && meterOn && shouldOfferRecordAsk(done.from, done.to)) {
      void recordAskFor(done.donorId, done.donorName, {
        id: done.id,
        title: done.title,
        amount: done.amount,
        won: done.to === "closed_won",
      })
    }
  }

  function rulesSaved() {
    toast("List updated")
    void reloadAfterSave()
  }

  // ── Not ready ─────────────────────────────────────────────────────────────

  if (data === null || view === null) {
    if (!failed) return <MajorGiftsSkeleton />
    return (
      <div data-testid="major-gifts" className="mx-auto flex w-full max-w-[1440px] flex-col items-center gap-4 px-4 py-16 text-center text-ink md:px-10">
        <p className="m-0 text-lg">Couldn&apos;t load this.</p>
        <button type="button" onClick={retry} className={BTN_SECONDARY}>
          Try again
        </button>
      </div>
    )
  }

  // ── The page ──────────────────────────────────────────────────────────────

  const { groups } = view
  const ownerMember = owner === null ? null : team.find((m) => m.userId === owner)
  const ownerPill = ownerMember ? { name: firstNameOf(ownerMember.name), isViewer: ownerMember.userId === data.viewerId } : null
  const rulesAllOff = !data.rules.includeWorking && !data.rules.includeAssigned && !data.rules.includeAmount
  const summary =
    peopleData && allRows.length > 0
      ? summaryLine({
          groups,
          kinds: data.kinds,
          meterOn,
          openAsks: { count: view.asks.openCount, total: view.asks.openTotal },
        })
      : null
  const canReachOut = data.features.quickLog && quickLog.enabled

  let left: React.ReactNode
  if (!peopleData) {
    left = <SectionError onRetry={() => void retrySection()} />
  } else if (allRows.length === 0) {
    left = (
      <div data-testid="mg-empty" className="flex flex-col items-start gap-3 rounded-[20px] border border-dashed border-border-strong p-6">
        <p className="m-0 text-lg font-semibold">
          {rulesAllOff ? "Every rule is switched off, so no one is listed." : "No one is on this page yet."}
        </p>
        {!rulesAllOff && (
          <p className="m-0 max-w-[52ch] text-ink-2">
            People appear here when their meter is nearly full, when they have an open ask, or when someone looks after them.
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => setRulesOpen(true)} className={BTN_SECONDARY}>
            Who&apos;s on this list
          </button>
          <button type="button" onClick={() => setAskTarget({ mode: "add", donor: null })} className={BTN_SECONDARY}>
            Add an ask
          </button>
        </div>
      </div>
    )
  } else {
    left = (
      <>
        {peopleData.amountRuleFailed && (
          <p role="status" className="m-0 text-ink-2">
            The amount rule couldn&apos;t be checked just now.
          </p>
        )}
        {meterOn && (
          <ReadyCards
            rows={groups.ready}
            anyListed={view.rows.length > 0}
            closest={groups.close[0] ?? null}
            ownerPill={ownerPill}
            team={team}
            viewerId={data.viewerId}
            today={data.today}
            expanded={expanded.has("ready")}
            onExpand={() => expand("ready")}
            onPlan={planAsk}
            onRecord={(p) => void recordAskFor(p.id, p.name)}
          />
        )}
        <section aria-labelledby="mg-people-heading" className="flex min-w-0 flex-col gap-6">
          <h2 id="mg-people-heading" className="sr-only">
            People on this page
          </h2>
          {view.rows.length === 0 && (
            <p className="m-0 text-ink-2">
              {ownerPill?.isViewer ? "No one on this page is in your portfolio." : `No one on this page is in ${ownerPill?.name ?? "that"}'s portfolio.`}
            </p>
          )}
          {GROUPS.map((g) => (
            <PeopleGroup
              key={g.key}
              groupKey={g.key}
              title={g.title}
              hint={g.hint}
              rows={groups[g.key]}
              expanded={expanded.has(g.key)}
              onExpand={() => expand(g.key)}
              team={team}
              viewerId={data.viewerId}
              today={data.today}
              meterOn={meterOn}
              canLog={canReachOut}
              onReachOut={(p) => quickLog.open({ id: p.id, name: p.name })}
            />
          ))}
        </section>
      </>
    )
  }

  const showPortfolios = pillsOn && (!data.week.ok || (view.portfolios?.length ?? 0) > 0)

  return (
    <div data-testid="major-gifts" className={COLUMN}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="m-0 text-[28px]/[36px] font-bold tracking-[-0.025em] text-ink md:text-[32px]/[40px]">Major gifts</h1>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => setRulesOpen(true)} className={BTN_TEXT}>
            Who&apos;s on this list
          </button>
          {data.meterChoice && (data.meterChoice.mode === "chosen" || data.canEditRules) && (
            <button type="button" data-testid="meter-choice-open" onClick={() => setMeterChoiceOpen(true)} className={BTN_TEXT}>
              Who has a meter
            </button>
          )}
          {meterOn && <PointsButton />}
          <button type="button" data-testid="mg-add-ask" onClick={() => setAskTarget({ mode: "add", donor: null })} className={BTN_SECONDARY}>
            <Plus aria-hidden="true" size={18} strokeWidth={1.75} />
            Add an ask
          </button>
        </div>
      </header>

      {pillsOn && <OwnerPills team={team} viewerId={data.viewerId} value={owner} onChange={pickOwner} />}

      {summary && (
        <ScoutLine dot size="summary" data-testid="mg-summary">
          {summary}
        </ScoutLine>
      )}

      <div className="grid min-w-0 items-start gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-8">{left}</div>
        <div className="flex min-w-0 flex-col gap-8">
          {data.asks.ok ? (
            <AsksCard
              summary={view.asks}
              fiscalYear={data.fiscalYear}
              onOpen={(ask) => setAskTarget({ mode: "edit", ask })}
              onAdd={() => setAskTarget({ mode: "add", donor: null })}
            />
          ) : (
            <section aria-labelledby="mg-asks-heading" data-testid="mg-asks" className="flex flex-col gap-3">
              <h2 id="mg-asks-heading" className="m-0 text-xl/7 font-bold text-ink">
                Asks in motion
              </h2>
              <SectionError onRetry={() => void retrySection()} />
            </section>
          )}
          {showPortfolios && (
            <PortfoliosPanel
              rows={view.portfolios}
              meterOn={meterOn}
              onPick={pickOwner}
              onRetry={() => void retrySection()}
            />
          )}
        </div>
      </div>

      <AskDialog target={askTarget} onOpenChange={(open) => !open && setAskTarget(null)} onDone={askDone} />
      <RulesDialog
        open={rulesOpen}
        onOpenChange={setRulesOpen}
        rules={data.rules}
        canEdit={data.canEditRules}
        meterOn={meterOn}
        onSaved={rulesSaved}
      />
      {data.meterChoice && (
        <MeterChoiceDialog
          open={meterChoiceOpen}
          onOpenChange={setMeterChoiceOpen}
          mode={data.meterChoice.mode}
          canEdit={data.canEditRules}
          onSaved={() => void reloadAfterSave()}
        />
      )}
      {recordPrompt && (
        <RecordAskDialog
          {...recordPrompt}
          open
          onOpenChange={(open) => !open && setRecordPrompt(null)}
          onSaved={() => void reloadAfterSave()}
        />
      )}
    </div>
  )
}
