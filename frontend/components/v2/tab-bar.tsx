"use client"

import * as React from "react"

/**
 * The tab bar of a v2 screen with more than one view (Giving, Mailings): real tabs, the chosen one
 * a soft pill. Arrow keys, Home and End move between tabs and choose as they go.
 *
 * `prefix` names the screen in element ids and test ids: tab "trends" of "giving" is
 * `giving-tab-trends` and controls `giving-panel-trends`. The screen renders the panels itself,
 * every one of them always, so each tab's `aria-controls` points at something.
 */

export const tabDomId = (prefix: string, key: string): string => `${prefix}-tab-${key}`
export const panelDomId = (prefix: string, key: string): string => `${prefix}-panel-${key}`

export function TabBar<T extends string>({
  label,
  prefix,
  tabs,
  current,
  onChange,
}: {
  /** What the group of tabs is called to a screen reader: the screen's name. */
  label: string
  prefix: string
  tabs: readonly { key: T; label: string }[]
  current: T
  onChange: (tab: T) => void
}) {
  const refs = React.useRef<Array<HTMLButtonElement | null>>([])

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    const last = tabs.length - 1
    let next: number
    switch (e.key) {
      case "ArrowRight":
        next = index === last ? 0 : index + 1
        break
      case "ArrowLeft":
        next = index === 0 ? last : index - 1
        break
      case "Home":
        next = 0
        break
      case "End":
        next = last
        break
      default:
        return
    }
    e.preventDefault()
    onChange(tabs[next].key)
    refs.current[next]?.focus()
  }

  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-2">
      {tabs.map((tab, i) => {
        const selected = tab.key === current
        return (
          <button
            key={tab.key}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="tab"
            id={tabDomId(prefix, tab.key)}
            data-testid={`${prefix}-tab-${tab.key}`}
            aria-selected={selected}
            aria-controls={panelDomId(prefix, tab.key)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={(e) => onKeyDown(e, i)}
            // Soft pill, as the current item in the menu: the chosen tab is filled and bold, the others plain.
            className={`h-11 cursor-pointer rounded-xl px-4 text-base transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none ${
              selected ? "bg-indigo-soft font-semibold text-indigo-text" : "font-medium text-ink-2 hover:bg-surface-2 hover:text-ink"
            }`}
          >
            {tab.label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * A tab named in the address ("?tab=trends"), read once and taken out of the address. `read` says
 * which tab a word means, or null for a word that is not one of this screen's tabs (left alone).
 * Browser only: call it from an effect or a handler.
 */
export function takeTabFromAddress<T extends string>(read: (word: string | null) => T | null): T | null {
  const params = new URLSearchParams(window.location.search)
  const tab = read(params.get("tab"))
  if (tab === null) return null
  params.delete("tab")
  const rest = params.toString()
  // Straight to the history (not router.replace), as the donors list does; every other parameter stays.
  window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`)
  return tab
}
