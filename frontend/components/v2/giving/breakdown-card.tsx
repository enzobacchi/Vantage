"use client"

import * as React from "react"

import { LINK_FOCUS } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { wholeMoney } from "@/lib/giving/format"
import type { BreakdownRow } from "@/lib/giving/methods"

export type BreakdownCardRow = BreakdownRow & { kind?: "fund" | "rest" | "none" }

interface BreakdownCardProps {
  title: string
  /** Null while the section failed. */
  rows: BreakdownCardRow[] | null
  onRetry: () => void
  /** Called by the "No fund yet" row. */
  onShowNoFund?: () => void
  "data-testid"?: string
}

/** A `--surface` panel of ruled rows: name, total written out, and a pill bar sized against the largest. */
export function BreakdownCard({ title, rows, onRetry, onShowNoFund, "data-testid": testId }: BreakdownCardProps) {
  const headingId = React.useId()
  return (
    <section
      aria-labelledby={headingId}
      data-testid={testId}
      className="flex min-w-0 flex-col gap-3 rounded-[20px] bg-surface p-6 md:p-7"
    >
      <h2 id={headingId} className="m-0 text-lg leading-[26px] font-bold">
        {title}
      </h2>
      {rows === null ? (
        <SectionError onRetry={onRetry} />
      ) : rows.length === 0 ? (
        <p className="m-0 text-ink-2">Nothing arrived in this period.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {rows.map((row) => (
            <li key={row.key} className="flex flex-col gap-2 border-t border-border py-3">
              <div className="flex items-baseline justify-between gap-4">
                {row.kind === "none" && onShowNoFund ? (
                  <button
                    type="button"
                    onClick={onShowNoFund}
                    className={`${LINK_FOCUS} min-h-11 text-left font-semibold text-indigo-text underline-offset-2 hover:underline`}
                  >
                    {row.label}
                  </button>
                ) : (
                  <span className="min-w-0 break-words">{row.label}</span>
                )}
                <span className="shrink-0 font-semibold tabular-nums">{wholeMoney(row.total)}</span>
              </div>
              <div aria-hidden="true" className="h-2.5 w-full overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full bg-indigo" style={{ width: `${row.share * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
