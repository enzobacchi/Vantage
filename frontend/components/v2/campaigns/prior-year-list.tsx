"use client"

import * as React from "react"
import Link from "next/link"
import { toast } from "sonner"

import { getCampaignPeopleV2 } from "@/app/actions/campaigns"
import { Chip } from "@/components/v2/chip"
import { BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { useQuickLog } from "@/components/touchpoints/quick-log"
import { priorYearRowLine, priorYearSummary } from "@/lib/campaigns/format"
import { PRIOR_YEAR_PAGE, type IsoDate, type PriorYearList as PriorYear, type PriorYearPerson, type Section } from "@/lib/campaigns/types"
import { initialsOf, isDonorId } from "@/lib/donors-list/format"
import { cn } from "@/lib/utils"

const FIRST_ROWS = 5
const TITLE = "Gave in these dates last year, not yet this year"

interface PriorYearListProps {
  campaignId: string
  list: Section<PriorYear> | "pending"
  features: { meter: boolean; quickLog: boolean }
  today: IsoDate
  onRetry: () => void
}

function Title() {
  return (
    <h2 id="campaign-prior-year-heading" className="m-0 text-xl leading-7 font-bold">
      {TITLE}
    </h2>
  )
}

/** Key this component by campaign id so the revealed and loaded-more rows start over for each campaign. */
export function PriorYearList({ campaignId, list, features, onRetry }: PriorYearListProps) {
  const quickLog = useQuickLog()
  const [revealed, setRevealed] = React.useState(false)
  const [extra, setExtra] = React.useState<PriorYearPerson[]>([])
  const [loadingMore, setLoadingMore] = React.useState(false)
  /** A page came back with nobody new: the list is shorter than its count said. */
  const [exhausted, setExhausted] = React.useState(false)
  const alive = React.useRef(true)
  React.useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const data = list !== "pending" && list.ok ? list.data : null
  // A reload that changed who is on the list (new dates, someone gave) drops the pages loaded for the old one.
  const signature = data ? `${data.from}|${data.to}|${data.people}|${data.total}` : null
  const [seenSignature, setSeenSignature] = React.useState(signature)
  if (signature !== null && signature !== seenSignature) {
    setSeenSignature(signature)
    setExtra([])
    setExhausted(false)
  }
  const rows = React.useMemo(() => {
    if (!data) return []
    const seen = new Set<string>()
    return [...data.rows, ...extra].filter((r) => (seen.has(r.donorId) ? false : (seen.add(r.donorId), true)))
  }, [data, extra])

  async function loadMore() {
    setLoadingMore(true)
    try {
      const result = await getCampaignPeopleV2({
        campaignId,
        offset: rows.length,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      })
      if (!alive.current) return
      if (result.ok) {
        const known = new Set(rows.map((r) => r.donorId))
        if (!result.rows.some((r) => !known.has(r.donorId))) setExhausted(true)
        setExtra((prev) => [...prev, ...result.rows])
      } else toast.error("Couldn't load more. Try again.")
    } catch {
      if (alive.current) toast.error("Couldn't load more. Try again.")
    } finally {
      if (alive.current) setLoadingMore(false)
    }
  }

  if (list === "pending") {
    return (
      <section aria-labelledby="campaign-prior-year-heading" aria-busy="true" className="flex flex-col gap-4">
        <Title />
        <div className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-14 w-full animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none" />
          ))}
        </div>
      </section>
    )
  }
  if (!list.ok) {
    return (
      <section aria-labelledby="campaign-prior-year-heading" className="flex flex-col gap-4">
        <Title />
        <SectionError onRetry={onRetry} />
      </section>
    )
  }
  if (list.data.people === 0) return null

  const total = list.data.people
  const shown = revealed ? rows : rows.slice(0, FIRST_ROWS)
  const remaining = total - rows.length
  const canReveal = !revealed && total > FIRST_ROWS
  const canLoadMore = revealed && remaining > 0 && !exhausted
  const reach = features.quickLog && quickLog.enabled

  return (
    <section aria-labelledby="campaign-prior-year-heading" data-testid="campaign-prior-year" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Title />
        <p className="m-0 text-ink-2">{priorYearSummary(list.data)}</p>
      </div>
      <ul className="m-0 flex list-none flex-col border-b border-border p-0">
        {shown.map((p) => (
          <li key={p.donorId} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border py-3">
            <div
              aria-hidden="true"
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-bold text-ink"
            >
              {initialsOf(p.name)}
            </div>
            <div className="flex min-w-0 flex-[1_1_200px] flex-col">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {isDonorId(p.donorId) ? (
                  <Link
                    prefetch={false}
                    href={`/dashboard/donors/${p.donorId}`}
                    className={cn(LINK_FOCUS, "inline-flex min-h-11 min-w-0 items-center font-semibold break-words hover:underline")}
                  >
                    {p.name}
                  </Link>
                ) : (
                  <span className="font-semibold break-words">{p.name}</span>
                )}
                {features.meter && p.ready && <Chip variant="ready">Ready to ask</Chip>}
              </div>
              <span className="-mt-1 text-sm leading-5 text-ink-2 tabular-nums">{priorYearRowLine(p)}</span>
            </div>
            {reach && (
              <button
                type="button"
                onClick={() => quickLog.open({ id: p.donorId, name: p.name })}
                aria-label={`Reach out to ${p.name}`}
                className={BTN_SECONDARY}
              >
                Reach out
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="flex">
        {canReveal && (
          <button type="button" onClick={() => setRevealed(true)} className={cn(BTN_TEXT, "-ml-2")}>
            See all {total.toLocaleString("en-US")}
          </button>
        )}
        {canLoadMore && (
          <button type="button" onClick={loadMore} disabled={loadingMore} className={cn(BTN_TEXT, "-ml-2")}>
            {loadingMore ? "Loading…" : `Show ${Math.min(PRIOR_YEAR_PAGE, remaining).toLocaleString("en-US")} more`}
          </button>
        )}
      </div>
    </section>
  )
}
