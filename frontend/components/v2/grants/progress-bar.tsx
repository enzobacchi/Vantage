"use client"

import * as React from "react"

/** The 12px pill bar (the Campaigns bar). The numbers are in its label; it never changes colour. */
export function ProgressBar({ label, percent }: { label: string; percent: number }) {
  const [grown, setGrown] = React.useState(false)
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setGrown(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <span role="img" aria-label={label} className="block h-3 w-full overflow-hidden rounded-full bg-surface-2">
      <span
        // A first payment shows as a full dot, never a sliver.
        className={`block h-full rounded-full bg-indigo transition-[width] duration-500 ease-out motion-reduce:transition-none ${
          grown && percent > 0 ? "min-w-3" : ""
        }`}
        style={{ width: `${grown ? percent : 0}%` }}
      />
    </span>
  )
}
