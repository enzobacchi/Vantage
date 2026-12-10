"use client"

import * as React from "react"
import { Calendar } from "lucide-react"

import { getGivingTrendsV2 } from "@/app/actions/giving"
import { BreakdownCard, type BreakdownCardRow } from "@/components/v2/giving/breakdown-card"
import { KeyNumbers } from "@/components/v2/giving/key-numbers"
import { MonthBarsChart } from "@/components/v2/giving/month-bars-chart"
import { RunningTotalChart } from "@/components/v2/giving/running-total-chart"
import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { ScoutLine } from "@/components/v2/scout-line"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { groupMethodTotals } from "@/lib/giving/methods"
import { yearChoices } from "@/lib/giving/period"
import { trendsSummary } from "@/lib/giving/scout"
import { fundRows } from "@/lib/giving/trends"
import type { GivingShell, IsoDate, TrendsData, TrendsYear } from "@/lib/giving/types"

const STALE_AFTER_MS = 60_000

type LoadMode = "first" | "period" | "quiet"

interface TrendsProps {
  shell: GivingShell
  year: TrendsYear
  onYearChange: (year: TrendsYear) => void
  /** Opens All gifts with Fund: No fund yet and these dates. */
  onShowNoFund: (range: { from: IsoDate; to: IsoDate }) => void
  /** Opens the add-a-gift sheet. */
  onAdd: () => void
  /** True while Trends is the tab on screen and Giving is the view on screen. */
  active: boolean
  /** Changes when a gift was changed on another tab: the numbers here are read again. */
  refreshKey?: number
}

const PULSE = "animate-pulse rounded-[20px] bg-surface-2 motion-reduce:animate-none"

function TrendsSkeleton() {
  return (
    <div aria-hidden="true" data-testid="trends-skeleton" className="@container flex flex-col gap-6">
      <div className="h-11 w-40 rounded-xl bg-surface-2" />
      <div className="h-24 max-w-3xl rounded-xl bg-surface-2" />
      <div className={`${PULSE} h-[480px]`} />
      <div className="grid gap-6 @min-[1200px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className={`${PULSE} h-[460px]`} />
        <div className={`${PULSE} h-[380px]`} />
      </div>
      <div className="grid gap-6 min-[900px]:grid-cols-2">
        <div className={`${PULSE} h-72`} />
        <div className={`${PULSE} h-72`} />
      </div>
    </div>
  )
}

export function Trends({ shell, year, onYearChange, onShowNoFund, onAdd, active, refreshKey = 0 }: TrendsProps) {
  const [data, setData] = React.useState<TrendsData | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [busy, setBusy] = React.useState(false)

  const requestId = React.useRef(0)
  const hasData = React.useRef(false)
  const loadedAt = React.useRef<number | null>(null)
  const activeRef = React.useRef(active)

  const choices = React.useMemo(
    () => yearChoices(shell.firstGiftDate, shell.today, shell.fiscalYearStartMonth),
    [shell.firstGiftDate, shell.today, shell.fiscalYearStartMonth]
  )
  const known = choices.some((c) => c.year === year)
  const effectiveYear: TrendsYear = known ? year : "this"

  React.useEffect(() => {
    if (!known) onYearChange("this")
  }, [known, onYearChange])

  const load = React.useCallback(
    async (mode: LoadMode) => {
      const id = ++requestId.current
      if (mode !== "quiet") {
        setBusy(true)
        setFailed(false)
      }
      let result: Awaited<ReturnType<typeof getGivingTrendsV2>>
      try {
        result = await getGivingTrendsV2({
          year: effectiveYear,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        })
      } catch {
        result = { ok: false, reason: "error" }
      }
      if (id !== requestId.current) return
      if (result.ok) {
        hasData.current = true
        loadedAt.current = Date.now()
        setData(result.data)
        setFailed(false)
      } else if (mode !== "quiet") {
        setFailed(true)
      }
      setBusy(false)
    },
    [effectiveYear]
  )

  // First load, and every change of period. Older answers are dropped by the counter.
  React.useEffect(() => {
    void Promise.resolve().then(() => load(hasData.current ? "period" : "first"))
  }, [load])
  React.useEffect(() => {
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [])

  // The tab stays mounted: coming back to it, or to the browser tab, after a minute reads it again.
  React.useEffect(() => {
    activeRef.current = active
    const check = () => {
      const at = loadedAt.current
      if (at !== null && Date.now() - at > STALE_AFTER_MS) void load("quiet")
    }
    if (active) check()
    const onVisible = () => {
      if (document.visibilityState === "visible" && activeRef.current) check()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [active, load])

  // A gift changed on the other tab: read again now if this tab is showing, otherwise when it next is.
  const seenRefresh = React.useRef(refreshKey)
  React.useEffect(() => {
    if (seenRefresh.current === refreshKey) return
    seenRefresh.current = refreshKey
    if (loadedAt.current !== null) loadedAt.current = 0
    if (activeRef.current) void load("quiet")
  }, [refreshKey, load])

  const retry = React.useCallback(() => void load(hasData.current ? "period" : "first"), [load])

  if (data === null) {
    if (failed) {
      return (
        <div data-testid="trends">
          <SectionError onRetry={retry} />
        </div>
      )
    }
    return (
      <div data-testid="trends" aria-busy="true">
        <TrendsSkeleton />
      </div>
    )
  }

  const { period } = data
  const startMonth = shell.fiscalYearStartMonth

  if (!data.hasGifts) {
    return (
      <div data-testid="trends" aria-busy={busy} className="flex flex-col gap-6">
        <ScoutLine size="summary">No gifts have arrived yet.</ScoutLine>
        <section className="flex flex-col items-start gap-3 rounded-[20px] bg-surface p-6 md:p-7">
          <h2 className="m-0 text-lg leading-[26px] font-bold">No gifts yet.</h2>
          <p className="m-0 text-ink-2">Connect QuickBooks and they arrive on their own, or add one by hand.</p>
          <button type="button" data-testid="trends-empty-add" onClick={onAdd} className={BTN_SECONDARY}>
            Add a gift by hand
          </button>
        </section>
      </div>
    )
  }

  const currentLabel = choices.find((c) => c.year === effectiveYear)?.label ?? "This year"
  const methodRows: BreakdownCardRow[] | null | undefined =
    data.byMethod === null ? undefined : data.byMethod.ok ? groupMethodTotals(data.byMethod.data) : null
  const fundCardRows: BreakdownCardRow[] | null | undefined =
    data.byFund === null ? undefined : data.byFund.ok ? fundRows(data.byFund.data) : null
  const showBoth = methodRows !== undefined && fundCardRows !== undefined

  return (
    <div
      data-testid="trends"
      aria-busy={busy}
      className={`@container flex flex-col gap-6 transition-opacity duration-150 motion-reduce:transition-none ${
        busy ? "opacity-60" : ""
      }`}
    >
      <div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={`Period: ${currentLabel}`} className={BTN_SECONDARY}>
              <Calendar aria-hidden="true" className="size-[18px]" strokeWidth={1.5} />
              {currentLabel}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={String(effectiveYear)}
              onValueChange={(v) => onYearChange(v === "this" ? "this" : Number(v))}
            >
              {choices.map((c) => (
                <DropdownMenuRadioItem key={String(c.year)} value={String(c.year)} className="min-h-11">
                  {c.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {failed ? (
        // The period asked for could not be loaded: say so rather than show another period's numbers under its name.
        <section className="rounded-[20px] border border-border p-6 md:p-7">
          <SectionError onRetry={retry} />
        </section>
      ) : (
        <>
          {data.pacing.ok ? (
            <>
              <ScoutLine size="summary" className="max-w-3xl">
                {trendsSummary(data.pacing.data, period, startMonth)}
              </ScoutLine>
              <RunningTotalChart trends={data.pacing.data} period={period} startMonth={startMonth} today={shell.today} />
              {/* Side by side only when Month by month keeps its 720px of drawing room (the Trends
                  area, not the window: the menu takes 232px of it). Narrower, they stack. */}
              <div className="grid gap-6 @min-[1200px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <MonthBarsChart trends={data.pacing.data} period={period} startMonth={startMonth} />
                <KeyNumbers
                  trends={data.pacing.data}
                  period={period}
                  newDonors={data.newDonors?.ok ? data.newDonors.data : null}
                  monthlyGivers={data.monthlyGivers?.ok ? data.monthlyGivers.data : null}
                />
              </div>
            </>
          ) : (
            <section className="rounded-[20px] border border-border p-6 md:p-7">
              <SectionError onRetry={retry} />
            </section>
          )}

          {(methodRows !== undefined || fundCardRows !== undefined) && (
            <div className={`grid gap-6 ${showBoth ? "min-[900px]:grid-cols-2" : ""}`}>
              {methodRows !== undefined && (
                <BreakdownCard
                  title="How gifts were given"
                  rows={methodRows}
                  onRetry={retry}
                  data-testid="trends-by-method"
                />
              )}
              {fundCardRows !== undefined && (
                <BreakdownCard
                  title="By fund"
                  rows={fundCardRows}
                  onRetry={retry}
                  onShowNoFund={() => onShowNoFund({ from: period.start, to: period.asOf })}
                  data-testid="trends-by-fund"
                />
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
