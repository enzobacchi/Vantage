"use client"

/**
 * The panel beside the v2 map: a "Show me · Plan a trip" switch over the two tabs. The switch looks like the
 * List / Map switch in the header (`view-toggle.tsx`) but is a real tab list (Radix Tabs: arrow keys move
 * between the tabs, each panel is labelled by its tab). From 1024px the panel is exactly as tall as the map
 * column beside it (its wrapper in donor-map-v2.tsx is `lg:relative`): the switch stays put and the open tab
 * scrolls inside it, so the page never scrolls past the map.
 */

import * as React from "react"
import * as TabsPrimitive from "@radix-ui/react-tabs"
import { Route, Search } from "lucide-react"

import type { PanelTab } from "@/lib/donor-map/show-me"
import { cn } from "@/lib/utils"

const TABS: ReadonlyArray<{ id: PanelTab; label: string; Icon: typeof Search }> = [
  { id: "show", label: "Show me", Icon: Search },
  { id: "trip", label: "Plan a trip", Icon: Route },
]

export interface MapPanelProps {
  tab: PanelTab
  onTabChange: (tab: PanelTab) => void
  showMe: React.ReactNode
  trip: React.ReactNode
}

export function MapPanel({ tab, onTabChange, showMe, trip }: MapPanelProps) {
  return (
    <TabsPrimitive.Root
      value={tab}
      onValueChange={(v) => onTabChange(v === "show" ? "show" : "trip")}
      data-testid="map-panel"
      className="flex min-w-0 flex-col rounded-[20px] border border-border lg:absolute lg:inset-0 lg:overflow-hidden"
    >
      <div className="px-6 pt-6 pb-5">
        <TabsPrimitive.List
          aria-label="Map tools"
          data-testid="map-panel-tabs"
          className="grid h-11 grid-cols-2 items-center rounded-xl bg-surface-2 p-[3px]"
        >
          {TABS.map(({ id, label, Icon }) => (
            <TabsPrimitive.Trigger
              key={id}
              value={id}
              data-testid={`map-panel-tab-${id}`}
              className={cn(
                "inline-flex h-[38px] min-w-0 cursor-pointer items-center justify-center gap-2 rounded-[10px] border-0 bg-transparent px-3 font-semibold whitespace-nowrap text-ink-2 transition-colors hover:text-ink motion-reduce:transition-none",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo",
                "data-[state=active]:bg-background data-[state=active]:text-ink"
              )}
            >
              <Icon aria-hidden="true" size={18} strokeWidth={1.75} className="shrink-0" />
              {label}
            </TabsPrimitive.Trigger>
          ))}
        </TabsPrimitive.List>
      </div>
      {TABS.map(({ id }) => (
        <TabsPrimitive.Content
          key={id}
          value={id}
          // Both stay mounted (hidden by the class below), so switching keeps each tab's place and typing.
          forceMount
          data-testid={`map-panel-content-${id}`}
          className="min-w-0 px-6 pb-6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain data-[state=inactive]:hidden"
        >
          {id === "show" ? showMe : trip}
        </TabsPrimitive.Content>
      ))}
    </TabsPrimitive.Root>
  )
}
