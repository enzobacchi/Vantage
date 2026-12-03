"use client"

import { LINK_FOCUS } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { peopleCountLine, portfolioLine } from "@/lib/major-gifts/scout"
import type { PortfolioRow } from "@/lib/major-gifts/types"

interface PortfoliosPanelProps {
  /** Null when the week's touchpoint counts could not be read. */
  rows: readonly PortfolioRow[] | null
  meterOn: boolean
  onPick: (userId: string) => void
  onRetry: () => void
}

/** The right column's "Portfolios": press one to switch on that person's pill. */
export function PortfoliosPanel({ rows, meterOn, onPick, onRetry }: PortfoliosPanelProps) {
  return (
    <section aria-labelledby="mg-portfolios-heading" data-testid="mg-portfolios" className="flex min-w-0 flex-col gap-3">
      <h2 id="mg-portfolios-heading" className="m-0 text-xl/7 font-bold text-ink">
        Portfolios
      </h2>
      {rows === null ? (
        <SectionError onRetry={onRetry} />
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {rows.map((r) => (
            <li key={r.userId} className="border-t border-border">
              <button
                type="button"
                onClick={() => onPick(r.userId)}
                className={`${LINK_FOCUS} flex min-h-11 w-full flex-col gap-0.5 py-3 text-left hover:bg-surface-2`}
              >
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-semibold break-words text-ink">{r.name}</span>
                  <span className="text-sm/5 text-ink-2 tabular-nums">{peopleCountLine(r.people)}</span>
                </span>
                <span className="text-sm/5 text-ink-2">{portfolioLine(r, { meterOn })}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
