"use client"

import * as React from "react"

import { barPercent, progressLabel } from "@/lib/campaigns/format"
import type { Campaign } from "@/lib/campaigns/types"

/** The 12px pill bar. The numbers are in its label; it never changes colour. */
export function ProgressBar({ campaign }: { campaign: Pick<Campaign, "name" | "goal" | "raised"> }) {
  const [grown, setGrown] = React.useState(false)
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setGrown(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  if (campaign.goal === null) return null
  const percent = barPercent(campaign.raised, campaign.goal)
  return (
    // Spans, not divs: the bar also sits inside the other-campaign buttons.
    <span
      role="img"
      aria-label={progressLabel(campaign)}
      className="block h-3 w-full overflow-hidden rounded-full bg-surface-2"
    >
      <span
        // A first gift shows as a full dot, never a sliver.
        className={`block h-full rounded-full bg-indigo transition-[width] duration-500 ease-out motion-reduce:transition-none ${
          grown && percent > 0 ? "min-w-3" : ""
        }`}
        style={{ width: `${grown ? percent : 0}%` }}
      />
    </span>
  )
}
