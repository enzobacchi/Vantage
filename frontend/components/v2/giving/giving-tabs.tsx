"use client"

import * as React from "react"

import type { GivingTab } from "@/lib/giving/types"

/** One list of tabs: "Arrived" will be one added entry. */
export const GIVING_TABS: readonly { key: GivingTab; label: string }[] = [
  { key: "gifts", label: "All gifts" },
  { key: "trends", label: "Trends" },
]

export const tabDomId = (key: GivingTab): string => `giving-tab-${key}`
export const panelDomId = (key: GivingTab): string => `giving-panel-${key}`

export function GivingTabs({ current, onChange }: { current: GivingTab; onChange: (tab: GivingTab) => void }) {
  const refs = React.useRef<Array<HTMLButtonElement | null>>([])

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    const last = GIVING_TABS.length - 1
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
    onChange(GIVING_TABS[next].key)
    refs.current[next]?.focus()
  }

  return (
    <div role="tablist" aria-label="Giving" className="flex gap-2">
      {GIVING_TABS.map((tab, i) => {
        const selected = tab.key === current
        return (
          <button
            key={tab.key}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="tab"
            id={tabDomId(tab.key)}
            data-testid={`giving-tab-${tab.key}`}
            aria-selected={selected}
            aria-controls={panelDomId(tab.key)}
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
