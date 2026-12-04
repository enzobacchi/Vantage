"use client"

import * as React from "react"
import { ListFilter, X } from "lucide-react"

import { BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import type { FilterKey } from "@/lib/giving/query"
import { SHORTCUT_LABELS, SHORTCUTS } from "@/lib/giving/query"
import type { ShortcutKey } from "@/lib/giving/types"

const PILL =
  "relative inline-flex min-h-10 cursor-pointer items-center rounded-full border-[1.5px] px-4 text-[15px] font-semibold transition-colors duration-150 ease-out after:absolute after:inset-x-0 after:-inset-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
const OFF = "border-border-strong bg-background text-ink hover:bg-surface-2"
const ON = "border-indigo bg-indigo-soft text-indigo-text"
const DEBOUNCE_MS = 300

export interface GiftsShowMeProps {
  /** The words in the query. An outside change resets the box. */
  q: string
  onQ: (q: string) => void
  /** The shortcut switched on, if any. */
  shortcut: ShortcutKey | null
  /** Whether "Didn't reach QuickBooks" is offered. */
  offerFailed: boolean
  onShortcut: (key: ShortcutKey) => void
  onFilter: () => void
  /** Changes when everything is cleared from outside, so text still waiting to be sent is dropped too. */
  resetKey: number
}

/** The "Show me" box, the Filter button and the shortcuts under them. */
export function GiftsShowMe({ q, onQ, shortcut, offerFailed, onShortcut, onFilter, resetKey }: GiftsShowMeProps) {
  const [text, setText] = React.useState(q)
  const [seenQ, setSeenQ] = React.useState(q)
  const [seenReset, setSeenReset] = React.useState(resetKey)

  // "Everything", "Clear all" and "Show everything" empty the box even when the typed text was not sent yet.
  if (resetKey !== seenReset) {
    setSeenReset(resetKey)
    setText("")
  }

  // An outside change of the words (a shortcut, Clear all, remembered state) resets the box.
  if (q !== seenQ) {
    setSeenQ(q)
    setText(q)
  }

  // Pushed into the query once typing has stopped for 300ms.
  React.useEffect(() => {
    if (text === q) return
    const timer = window.setTimeout(() => {
      setSeenQ(text)
      onQ(text)
    }, DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [text, q, onQ])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-[52px] w-full max-w-[720px] min-w-0 flex-1 items-center gap-3 rounded-2xl border-[1.5px] border-border-strong bg-background px-[18px] transition-colors duration-150 ease-out focus-within:border-indigo motion-reduce:transition-none">
          <label htmlFor="gifts-show-me" className="shrink-0 font-semibold text-ink">
            Show me
          </label>
          <input
            id="gifts-show-me"
            data-testid="gifts-showme-input"
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="a name or an amount"
            maxLength={100}
            autoComplete="off"
            className="h-11 min-w-0 flex-1 border-0 bg-transparent text-ink outline-none placeholder:text-ink-3"
          />
        </div>
        <button type="button" data-testid="gifts-filter-open" onClick={onFilter} className={BTN_SECONDARY}>
          <ListFilter aria-hidden="true" size={18} strokeWidth={1.5} />
          Filter
        </button>
      </div>
      <div role="group" aria-label="Shortcuts" className="flex flex-wrap gap-2">
        {SHORTCUTS.filter((key) => key !== "quickbooks_failed" || offerFailed).map((key) => (
          <button
            key={key}
            type="button"
            data-testid={`shortcut-${key}`}
            aria-pressed={shortcut === key}
            onClick={() => onShortcut(key)}
            className={`${PILL} ${shortcut === key ? ON : OFF}`}
          >
            {SHORTCUT_LABELS[key]}
          </button>
        ))}
      </div>
    </div>
  )
}

/** One removable chip per filter that is on, then "Clear all". Nothing when no filter is on. */
export function ActiveFilters({
  filters,
  onRemove,
  onClearAll,
}: {
  filters: { key: FilterKey; label: string }[]
  onRemove: (key: FilterKey) => void
  onClearAll: () => void
}) {
  if (filters.length === 0) return null
  return (
    <ul data-testid="active-filters" aria-label="Filters that are on" className="m-0 flex list-none flex-wrap items-center gap-2 p-0">
      {filters.map((f) => (
        <li key={f.key}>
          <span className="inline-flex min-h-9 items-center gap-1 rounded-full border border-border-strong bg-background pl-3 text-sm font-semibold text-ink">
            {f.label}
            <button
              type="button"
              data-testid="filter-remove"
              aria-label={`Remove filter: ${f.label}`}
              onClick={() => onRemove(f.key)}
              className={`${LINK_FOCUS} relative inline-flex size-9 items-center justify-center rounded-full text-ink-2 hover:text-ink after:absolute after:-inset-1 after:content-['']`}
            >
              <X aria-hidden="true" size={16} strokeWidth={1.5} />
            </button>
          </span>
        </li>
      ))}
      <li>
        <button type="button" data-testid="filters-clear-all" onClick={onClearAll} className={BTN_TEXT}>
          Clear all
        </button>
      </li>
    </ul>
  )
}
