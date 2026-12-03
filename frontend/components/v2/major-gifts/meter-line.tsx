import { meterToGo } from "@/lib/major-gifts/scout"
import type { PersonMeter } from "@/lib/major-gifts/types"
import { cn } from "@/lib/utils"

/** A person's meter: the bar and its numbers in words ("100 of 150 · 50 to go", "80 of 80 · Ready"). */
export function MeterLine({ meter, className }: { meter: PersonMeter; className?: string }) {
  const full = meter.capacity > 0 && meter.fill >= meter.capacity
  const pct = meter.capacity > 0 ? Math.min(Math.max(meter.fill / meter.capacity, 0), 1) * 100 : 0
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <div
        role="img"
        aria-label={`Meter: ${Math.round(Math.min(meter.fill, meter.capacity))} of ${Math.round(meter.capacity)} points${full ? ", full" : ""}`}
        className="h-2.5 w-full rounded-full bg-surface-2"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-200 ease-out motion-reduce:transition-none",
            full ? "bg-marigold" : "bg-indigo"
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className={cn("text-sm leading-5 tabular-nums", full ? "font-semibold text-marigold-ink" : "text-ink-2")}>
        {meterToGo(meter)}
      </span>
    </div>
  )
}
