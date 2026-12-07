"use client"

import * as React from "react"

import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { NeedsYouRow, type QuickLogControl } from "@/components/v2/home/needs-you-row"
import { SectionError } from "@/components/v2/home/section-error"
import { needsYouEmptyLine } from "@/lib/home/setup"
import { NEED_REASON_ORDER, type NeedReason, type NeedRow, type NeedsYou } from "@/lib/home/types"

const MORE_LABEL: Record<NeedReason, (n: number) => string> = {
  ready_to_ask: (n) => `${n} more ready to ask`,
  follow_up_due: (n) => (n === 1 ? "1 more follow-up due" : `${n} more follow-ups due`),
  thank_them: (n) => `${n} more to thank`,
  slipping_away: (n) => `${n} more slipping away`,
}

const GROUP_LABEL: Record<NeedReason, string> = {
  ready_to_ask: "Ready to ask",
  follow_up_due: "Follow-ups due",
  thank_them: "To thank",
  slipping_away: "Slipping away",
}

interface NeedsYouListProps {
  needsYou: NeedsYou | null
  /** Keys of rows marked done or thanked, inside their undo window. */
  resolved: ReadonlySet<string>
  quickLog: QuickLogControl
  onResolve: (row: NeedRow) => void
  onUndo: (row: NeedRow) => void
  onHold: (row: NeedRow) => void
  onUndoFailed: (row: NeedRow) => void
  onStale: () => void
  /** Spoken to screen readers when a row is resolved or an undo completes. */
  announcement: string
  onRetry: () => void
  /** false only when the organisation is known to have nobody in it yet. */
  hasPeople: boolean | null
}

export function NeedsYouList({ needsYou, resolved, quickLog, onResolve, onUndo, onHold, onUndoFailed, onStale, announcement, onRetry, hasPeople }: NeedsYouListProps) {
  const [open, setOpen] = React.useState<ReadonlySet<NeedReason>>(new Set())

  function toggle(reason: NeedReason) {
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(reason)) next.delete(reason)
      else next.add(reason)
      return next
    })
  }

  let body: React.ReactNode
  if (needsYou === null) {
    body = <SectionError onRetry={onRetry} />
  } else {
    const hasMore = NEED_REASON_ORDER.some((r) => needsYou.moreCounts[r] > 0 || needsYou.more[r].length > 0)
    if (needsYou.rows.length === 0 && !hasMore) {
      body = (
        <div data-testid="needs-you-empty" className="rounded-[20px] bg-surface p-6">
          {needsYouEmptyLine(hasPeople)}
        </div>
      )
    } else {
      const primaryKey = needsYou.rows.find((r) => r.reason === "ready_to_ask" && !resolved.has(r.key))?.key
      body = (
        <>
          {needsYou.rows.length > 0 && (
            <div className="flex flex-col border-b border-border">
              {needsYou.rows.map((row) => (
                <NeedsYouRow
                  key={row.key}
                  row={row}
                  primary={row.key === primaryKey}
                  resolved={resolved.has(row.key)}
                  quickLog={quickLog}
                  onResolve={onResolve}
                  onUndo={onUndo}
                  onHold={onHold}
                  onUndoFailed={onUndoFailed}
                  onStale={onStale}
                />
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-x-4">
            {NEED_REASON_ORDER.filter((r) => needsYou.moreCounts[r] > 0).map((r) => (
              <button
                key={r}
                type="button"
                aria-expanded={open.has(r)}
                onClick={() => toggle(r)}
                className={BTN_TEXT}
              >
                {MORE_LABEL[r](needsYou.moreCounts[r])}
              </button>
            ))}
          </div>
          {NEED_REASON_ORDER.filter((r) => open.has(r) && needsYou.moreCounts[r] > 0).map((r) => {
            const extra = needsYou.more[r]
            return (
              <div key={r} className="flex flex-col gap-2">
                <h3 className="m-0 text-sm leading-5 font-semibold text-ink-2">{GROUP_LABEL[r]}</h3>
                <div className="flex flex-col border-b border-border">
                  {extra.map((row) => (
                    <NeedsYouRow
                      key={row.key}
                      row={row}
                      primary={false}
                      resolved={resolved.has(row.key)}
                      quickLog={quickLog}
                      onResolve={onResolve}
                      onUndo={onUndo}
                      onHold={onHold}
                      onUndoFailed={onUndoFailed}
                      onStale={onStale}
                    />
                  ))}
                </div>
                {needsYou.moreCounts[r] > extra.length && (
                  <p className="m-0 text-sm leading-5 text-ink-2">
                    Showing {extra.length} of {needsYou.moreCounts[r]}.
                  </p>
                )}
              </div>
            )
          })}
        </>
      )
    }
  }

  return (
    <section data-testid="needs-you" className="flex flex-col gap-4">
      <h2 className="m-0 text-xl leading-7 font-bold tracking-[-0.01em]">Needs you</h2>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
      {body}
    </section>
  )
}
