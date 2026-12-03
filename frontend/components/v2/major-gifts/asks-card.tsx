"use client"

import * as React from "react"
import { Plus } from "lucide-react"

import { BTN_SECONDARY, BTN_TEXT, LINK_FOCUS, formatMoney } from "@/components/v2/home/home-utils"
import { OPEN_STAGES, STAGE_LABEL, declinedLabel, receivedLabel, stageTotalLine, summariseAsks } from "@/lib/major-gifts/asks"
import { STAGE_CAP } from "@/lib/major-gifts/rules"
import type { AskRow, AskStage, FiscalYearWindow } from "@/lib/major-gifts/types"

type Summary = ReturnType<typeof summariseAsks>
type Group = Summary["received"]

interface AsksCardProps {
  summary: Summary
  fiscalYear: FiscalYearWindow
  onOpen: (ask: AskRow) => void
  onAdd: () => void
}

function AskRowButton({ ask, onOpen }: { ask: AskRow; onOpen: (ask: AskRow) => void }) {
  const what = ask.title.trim()
  return (
    <li data-testid="mg-ask-row" data-ask-id={ask.id} className="border-t border-border">
      <button
        type="button"
        onClick={() => onOpen(ask)}
        className={`${LINK_FOCUS} flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left hover:bg-surface-2`}
      >
        <span className="min-w-0 break-words text-ink">{what ? `${ask.donorName} · ${what}` : ask.donorName}</span>
        <span className="shrink-0 font-semibold text-ink tabular-nums">{formatMoney(ask.amount)}</span>
      </button>
    </li>
  )
}

function Rows({ rows, expanded, onExpand, onOpen }: { rows: readonly AskRow[]; expanded: boolean; onExpand: () => void; onOpen: (ask: AskRow) => void }) {
  const shown = expanded ? rows : rows.slice(0, STAGE_CAP)
  return (
    <>
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map((a) => (
          <AskRowButton key={a.id} ask={a} onOpen={onOpen} />
        ))}
      </ul>
      {!expanded && rows.length > STAGE_CAP && (
        <div className="border-t border-border pt-1">
          <button type="button" onClick={onExpand} className={BTN_TEXT}>
            Show all {rows.length}
          </button>
        </div>
      )}
    </>
  )
}

/** The right column's "Asks in motion". */
export function AsksCard({ summary, fiscalYear, onOpen, onAdd }: AsksCardProps) {
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(new Set())
  const expand = (key: string) => setExpanded((prev) => new Set(prev).add(key))
  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const closedLine = (stage: "received" | "declined", label: string, g: Group) => {
    const open = expanded.has(stage)
    // Declined asks are counted, not totalled: money that did not come is not a figure to show.
    const text =
      stage === "declined"
        ? `${label} · ${g.count.toLocaleString("en-US")} ${g.count === 1 ? "ask" : "asks"}`
        : `${label} · ${stageTotalLine(g)}`
    if (g.count === 0) {
      // Nothing to list, so it is a line, not a button that opens onto nothing.
      return (
        <div data-testid={`mg-stage-${stage}`} className="flex flex-col border-t border-border">
          <p className="m-0 flex min-h-11 items-center py-2 font-semibold break-words text-ink tabular-nums">{text}</p>
        </div>
      )
    }
    return (
      <div data-testid={`mg-stage-${stage}`} className="flex flex-col border-t border-border">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => toggle(stage)}
          className={`${LINK_FOCUS} flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left font-semibold text-ink tabular-nums hover:bg-surface-2`}
        >
          <span className="min-w-0 break-words">{text}</span>
        </button>
        {open && <Rows rows={g.rows} expanded={expanded.has(`${stage}:all`)} onExpand={() => expand(`${stage}:all`)} onOpen={onOpen} />}
      </div>
    )
  }

  return (
    <section aria-labelledby="mg-asks-heading" data-testid="mg-asks" className="flex min-w-0 flex-col gap-4">
      <h2 id="mg-asks-heading" className="m-0 text-xl/7 font-bold text-ink">
        Asks in motion
      </h2>
      {summary.openCount === 0 && (
        <div className="flex flex-col items-start gap-3">
          <p className="m-0 text-lg font-semibold text-ink">No asks in motion.</p>
          <p className="m-0 text-ink-2">Add one when you start planning an ask.</p>
          <button type="button" onClick={onAdd} className={BTN_SECONDARY}>
            <Plus aria-hidden="true" size={18} strokeWidth={1.75} />
            Add an ask
          </button>
        </div>
      )}
      {OPEN_STAGES.map((stage: AskStage) => {
        const g = summary.open[stage as "planning" | "asked" | "promised"]
        if (g.count === 0) return null
        return (
          <div key={stage} data-testid={`mg-stage-${stage}`} className="flex min-w-0 flex-col">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 pb-2">
              <h3 className="m-0 text-base/6 font-bold text-ink">{STAGE_LABEL[stage]}</h3>
              <p className="m-0 text-sm/5 text-ink-2 tabular-nums">{stageTotalLine(g)}</p>
            </div>
            <Rows rows={g.rows} expanded={expanded.has(stage)} onExpand={() => expand(stage)} onOpen={onOpen} />
          </div>
        )
      })}
      <div className="flex min-w-0 flex-col">
        {closedLine("received", receivedLabel(fiscalYear), summary.received)}
        {summary.declined.count > 0 && closedLine("declined", declinedLabel(fiscalYear), summary.declined)}
      </div>
    </section>
  )
}
