"use client"

import { TabBar, panelDomId as panelId, tabDomId as tabId } from "@/components/v2/tab-bar"
import type { GivingTab } from "@/lib/giving/types"

/** One list of tabs: "Arrived" will be one added entry. */
export const GIVING_TABS: readonly { key: GivingTab; label: string }[] = [
  { key: "gifts", label: "All gifts" },
  { key: "trends", label: "Trends" },
]

export const tabDomId = (key: GivingTab): string => tabId("giving", key)
export const panelDomId = (key: GivingTab): string => panelId("giving", key)

export function GivingTabs({ current, onChange }: { current: GivingTab; onChange: (tab: GivingTab) => void }) {
  return <TabBar label="Giving" prefix="giving" tabs={GIVING_TABS} current={current} onChange={onChange} />
}
