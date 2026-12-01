import { cn } from "@/lib/utils"

/** Scout's marigold dot: marks words Scout wrote and anything that is Scout's. Decorative. */
export function ScoutDot({ size = 10, className }: { size?: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block shrink-0 rounded-full bg-marigold", className)}
      style={{ width: size, height: size }}
    />
  )
}
