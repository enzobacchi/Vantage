/** The one quiet line under the map: who is not on it and why, with the single "try placing them again". */

import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { notOnMapLine } from "@/lib/donor-map/format"
import type { NotOnMap as NotOnMapCounts } from "@/lib/donor-map/types"

interface NotOnMapProps {
  counts: NotOnMapCounts
  placing: "quiet" | "manual" | "done"
  canRetry: boolean
  /** False when the map's empty state is showing its own "Try placing them again". */
  showRetry: boolean
  result: string | null
  onRetry: () => void
}

export function NotOnMap({ counts, placing, canRetry, showRetry, result, onRetry }: NotOnMapProps) {
  const line = notOnMapLine(counts, placing !== "done")
  if (line === null && result === null) return null
  const manual = placing === "manual"
  return (
    <div data-testid="not-on-map" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-2">
      {line !== null && <p className="m-0">{line}</p>}
      {showRetry && (canRetry || manual) && (
        <button type="button" data-testid="not-on-map-retry" disabled={manual} onClick={onRetry} className={BTN_TEXT}>
          {manual ? "Placing…" : "Try placing them again"}
        </button>
      )}
      {result !== null && (
        <p role="status" data-testid="not-on-map-result" className="m-0">
          {result}
        </p>
      )}
    </div>
  )
}
