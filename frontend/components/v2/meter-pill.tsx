import { cn } from "@/lib/utils"

/** A donor's touchpoint meter: a track with its fill, and the numbers in words. */
export function MeterPill({ fill, capacity, className }: { fill: number; capacity: number; className?: string }) {
  const full = capacity > 0 && fill >= capacity
  const n = Math.round(Math.min(fill, capacity))
  const cap = Math.round(capacity)
  const pct = capacity > 0 ? Math.min(Math.max(fill / capacity, 0), 1) * 100 : 0
  return (
    <div className={cn("flex w-full max-w-[360px] items-center gap-3", className)}>
      <div
        role="img"
        aria-label={`Meter: ${n} of ${cap} points${full ? ", full" : ""}`}
        className="h-2.5 min-w-0 flex-1 rounded-full bg-surface-2"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-200 ease-out motion-reduce:transition-none",
            full ? "bg-marigold" : "bg-indigo"
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="shrink-0 text-sm leading-5 text-ink-2 tabular-nums">
        {n} of {cap}
        {full ? " · Ready" : ""}
      </span>
    </div>
  )
}
