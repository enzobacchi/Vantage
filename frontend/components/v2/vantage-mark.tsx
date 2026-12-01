import { cn } from "@/lib/utils"

/** The Vantage mark: a person at a lookout (a V) with a dot of first light above. */
export function VantageMark({ size = 30, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} role="img" aria-label="Vantage" className={cn("shrink-0", className)}>
      <path
        d="M6 10 16 26 26 10"
        fill="none"
        className="stroke-indigo"
        strokeWidth={4.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={16} cy={8} r={3.4} className="fill-marigold" />
    </svg>
  )
}
