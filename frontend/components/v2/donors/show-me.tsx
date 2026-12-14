"use client"

import type * as React from "react"

import type { ChipKey, FilterSuggestion } from "@/lib/donors-list/types"

const PILL =
  "relative inline-flex min-h-10 cursor-pointer items-center rounded-full border-[1.5px] px-4 text-[15px] font-semibold max-md:shrink-0 max-md:whitespace-nowrap transition-colors duration-150 ease-out after:absolute after:inset-x-0 after:-inset-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
const OFF = "border-border-strong bg-background text-ink hover:bg-surface-2"
const ON = "border-indigo bg-indigo-soft text-indigo-text"

export interface ShowMeProps {
  q: string
  onQ: (q: string) => void
  chips: Array<{ key: ChipKey; label: string; on: boolean; disabled: boolean }>
  onChip: (key: ChipKey) => void
  filters: Array<{ suggestion: FilterSuggestion; on: boolean }>
  onFilter: (s: FilterSuggestion) => void
  /** The Lists button: left of the box, above it under 768px. */
  lists?: React.ReactNode
  /** The chosen list's bar. It takes the suggestions' row: the suggestions are not shown with it. */
  bar?: React.ReactNode
  placeholder?: string
}

/** The "Show me" box and, under it, the suggestions or the chosen list's bar. */
export function ShowMe({ q, onQ, chips, onChip, filters, onFilter, lists, bar, placeholder }: ShowMeProps) {
  const hasBar = bar !== undefined && bar !== null
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        {lists}
        {/* min-w-0: beside the Lists button the box gives way, instead of pushing the page sideways. */}
        <div className="flex h-[52px] w-full max-w-[720px] min-w-0 items-center gap-3 rounded-2xl border-[1.5px] border-border-strong bg-background px-[18px] transition-colors duration-150 ease-out focus-within:border-indigo motion-reduce:transition-none">
          <label htmlFor="donors-show-me" className="shrink-0 font-semibold text-ink">
            Show me
          </label>
          <input
            id="donors-show-me"
            data-testid="showme-input"
            type="text"
            value={q}
            onChange={(e) => onQ(e.target.value)}
            placeholder={placeholder ?? "a name, or a kind of person"}
            maxLength={100}
            autoComplete="off"
            className="h-11 min-w-0 flex-1 border-0 bg-transparent text-ink outline-none placeholder:text-ink-3"
          />
        </div>
      </div>
      {/* Under 768px the suggestions are one row that slides sideways, edge to edge, so the list starts sooner. */}
      {(!hasBar || filters.length > 0) && (
        <div
          role="group"
          aria-label="Suggestions"
          className="flex flex-wrap gap-2 max-md:-mx-4 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-4 max-md:py-1 max-md:[scrollbar-width:none] sm:max-md:-mx-6 sm:max-md:px-6"
        >
          {!hasBar &&
            chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                data-testid={`chip-${chip.key}`}
                aria-pressed={chip.on}
                disabled={chip.disabled}
                title={chip.disabled ? "Couldn't load this." : undefined}
                onClick={() => onChip(chip.key)}
                className={`${PILL} ${chip.on ? ON : OFF}`}
              >
                {chip.label}
              </button>
            ))}
          {filters.map(({ suggestion, on }) => (
            <button
              key={suggestion.kind === "tag" ? `tag:${suggestion.tagId}` : `owner:${suggestion.owner}`}
              type="button"
              data-testid="filter-suggestion"
              aria-pressed={on}
              onClick={() => onFilter(suggestion)}
              className={`${PILL} ${on ? ON : OFF}`}
            >
              {suggestion.label}
            </button>
          ))}
        </div>
      )}
      {bar}
    </div>
  )
}
