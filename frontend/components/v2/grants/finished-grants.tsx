"use client"

import * as React from "react"
import { ChevronDown } from "lucide-react"

import { GrantCard, type GrantCardProps } from "@/components/v2/grants/grant-card"
import { periodLine, progressWords } from "@/lib/grants/progress"
import type { GrantView } from "@/lib/grants/types"

interface FinishedGrantsProps extends Omit<GrantCardProps, "view"> {
  views: GrantView[]
}

/** Grants whose end date has passed with nothing left to send: closed until asked for. */
export function FinishedGrants({ views, ...card }: FinishedGrantsProps) {
  const [open, setOpen] = React.useState(false)
  const [shown, setShown] = React.useState<Set<string>>(() => new Set())
  const toggle = (id: string) =>
    setShown((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })

  return (
    <section className="flex flex-col gap-2">
      <h2 className="m-0">
        <button
          type="button"
          data-testid="grants-finished-toggle"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-2 text-xl leading-7 font-bold text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
        >
          <ChevronDown
            aria-hidden="true"
            className={`size-[18px] transition-transform duration-150 motion-reduce:transition-none ${open ? "" : "-rotate-90"}`}
            strokeWidth={1.75}
          />
          Finished ({views.length})
        </button>
      </h2>
      {open && (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {views.map((view) => {
            const { grant, totals } = view
            const words = progressWords(grant.kind, grant.awardedAmount, totals.received)
            const expanded = shown.has(grant.id)
            return (
              <li key={grant.id} className="flex flex-col gap-3">
                <button
                  type="button"
                  data-testid="finished-row"
                  data-grant-id={grant.id}
                  aria-expanded={expanded}
                  onClick={() => toggle(grant.id)}
                  className="flex min-h-11 w-full cursor-pointer flex-col items-start gap-1 rounded-xl border border-border px-4 py-3 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
                >
                  <span className="font-semibold text-ink">{grant.funderName}</span>
                  {grant.purpose && <span className="text-sm leading-5 text-ink-2">{grant.purpose}</span>}
                  <span className="text-ink-2 tabular-nums">
                    {words.figure} {words.rest}
                  </span>
                  <span className="text-sm leading-5 text-ink-2">{periodLine(grant, card.today)}</span>
                </button>
                {expanded && <GrantCard view={view} {...card} />}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
