"use client"

import * as React from "react"

import { LINK_FOCUS } from "@/components/v2/home/home-utils"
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
    <div role="tablist" aria-label="Giving" className="flex gap-6 border-b border-border">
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
            className={`${LINK_FOCUS} -mb-px h-11 rounded-none border-b-2 px-1 text-base font-semibold transition-colors duration-150 ease-out motion-reduce:transition-none ${
              selected ? "border-indigo text-indigo-text" : "border-transparent text-ink-2 hover:text-ink"
            }`}
          >
            {tab.label}
          </button>
        )
      })}
    </div>
  )
}
