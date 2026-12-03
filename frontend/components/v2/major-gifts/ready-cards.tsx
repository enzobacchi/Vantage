"use client"

import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { MeterLine } from "@/components/v2/major-gifts/meter-line"
import { ScoutLine } from "@/components/v2/scout-line"
import { initialsOf } from "@/lib/donors-list/format"
import { READY_CAP } from "@/lib/major-gifts/rules"
import { emptyReadyLine, readyCardLine, relationshipLine } from "@/lib/major-gifts/scout"
import type { OwnerOption, PersonRow } from "@/lib/major-gifts/types"

interface ReadyCardsProps {
  rows: readonly PersonRow[]
  /** People are listed on the page (so an empty Ready section is worth explaining). */
  anyListed: boolean
  /** The first person in Getting close. */
  closest: PersonRow | null
  /** The pill that is on, for "Nobody in Sam's portfolio is ready yet." */
  ownerPill: { name: string; isViewer: boolean } | null
  team: readonly OwnerOption[]
  viewerId: string
  today: string
  expanded: boolean
  onExpand: () => void
  onPlan: (row: PersonRow) => void
  onRecord: (row: PersonRow) => void
}

/** The Ready to ask section. The parent renders it only when the touchpoint meter is on. */
export function ReadyCards({
  rows,
  anyListed,
  closest,
  ownerPill,
  team,
  viewerId,
  today,
  expanded,
  onExpand,
  onPlan,
  onRecord,
}: ReadyCardsProps) {
  if (rows.length === 0 && !anyListed) return null
  const shown = expanded ? rows : rows.slice(0, READY_CAP)

  return (
    <section aria-labelledby="mg-ready-heading" data-testid="mg-ready" className="flex min-w-0 flex-col gap-4">
      <h2 id="mg-ready-heading" className="m-0 text-xl/7 font-bold text-ink">
        Ready to ask
      </h2>
      {rows.length === 0 ? (
        <div className="rounded-[20px] border border-dashed border-border-strong p-5">
          <ScoutLine dot size="line">
            {emptyReadyLine({ closest, ownerPill })}
          </ScoutLine>
        </div>
      ) : (
        <>
          <ul data-testid="mg-group-ready" className="m-0 flex list-none flex-col gap-3 p-0">
            {shown.map((p, i) => (
              <li
                key={p.id}
                data-testid="mg-ready-card"
                data-donor-id={p.id}
                className="flex min-w-0 flex-col gap-4 rounded-[20px] bg-marigold-soft p-5"
              >
                <div className="flex items-center gap-4">
                  <div
                    aria-hidden="true"
                    className="flex size-12 shrink-0 items-center justify-center rounded-full bg-background text-lg font-bold text-marigold-ink"
                  >
                    {initialsOf(p.name)}
                  </div>
                  <div className="flex min-w-0 flex-col">
                    <h3 className="m-0 text-lg/7 font-bold break-words text-ink">{p.name}</h3>
                    <p className="m-0 text-sm/5 text-ink">{relationshipLine(p, team, viewerId)}</p>
                  </div>
                </div>
                {/* The detail is read for the first hundred full meters; past that the line says only what is known. */}
                <ScoutLine dot size="line">
                  {readyCardLine(
                    p.ready ?? { filledOn: null, filledKindLabel: null, touchpointsSince: 0, hadAsk: false },
                    today
                  )}
                </ScoutLine>
                {p.meter && <MeterLine meter={p.meter} className="max-w-[360px]" />}
                <div className="flex flex-wrap gap-3">
                  <button type="button" onClick={() => onPlan(p)} className={i === 0 ? BTN_PRIMARY : BTN_SECONDARY}>
                    Plan the ask
                  </button>
                  <button type="button" onClick={() => onRecord(p)} className={BTN_SECONDARY}>
                    Record an ask
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {!expanded && rows.length > READY_CAP && (
            <div>
              <button type="button" onClick={onExpand} className={BTN_TEXT}>
                Show all {rows.length}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
