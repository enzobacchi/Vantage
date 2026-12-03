import type { ReactNode } from "react"
import { Check } from "lucide-react"

import { cn } from "@/lib/utils"

const BASE = "inline-flex h-7 items-center gap-2 rounded-full px-3 text-sm font-semibold"

/** A small status label. The words carry the meaning; the colour only backs them up. */
export function Chip({ variant, children }: { variant: "ready" | "neutral" | "arrived"; children: ReactNode }) {
  if (variant === "ready") {
    return (
      <span className={cn(BASE, "bg-marigold-soft text-marigold-ink")}>
        <span aria-hidden="true" className="size-2 rounded-full bg-marigold" />
        {children}
      </span>
    )
  }
  if (variant === "arrived") {
    return (
      <span className={cn(BASE, "bg-green-soft text-green")}>
        <Check aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
        {children}
      </span>
    )
  }
  return <span className={cn(BASE, "border border-border-strong")}>{children}</span>
}
