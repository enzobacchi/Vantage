import type { ReactNode } from "react"

import { ScoutDot } from "@/components/v2/scout-dot"
import { cn } from "@/lib/utils"

interface ScoutLineProps {
  children: ReactNode
  /** Show Scout's marigold dot to the left of the first line. */
  dot?: boolean
  size?: "line" | "headline"
  as?: "p" | "h1"
  className?: string
  "data-testid"?: string
}

/** Words Scout wrote: Lora, with the marigold dot beside the first line. Never used for what a person typed. */
export function ScoutLine({
  children,
  dot = false,
  size = "line",
  as: Tag = "p",
  className,
  "data-testid": testId,
}: ScoutLineProps) {
  const headline = size === "headline"
  const text = (
    <Tag
      data-testid={testId}
      className={cn(
        "font-scout m-0 text-ink",
        headline
          ? "max-w-[22ch] text-[28px] leading-9 font-normal tracking-[-0.015em] text-balance sm:text-[40px] sm:leading-[50px]"
          : "max-w-[58ch] text-[17px] leading-[27px]",
        !dot && className
      )}
    >
      {children}
    </Tag>
  )
  if (!dot) return text
  return (
    <div className={cn("flex min-w-0 gap-3 sm:gap-4", className)}>
      <ScoutDot size={headline ? 14 : 10} className={headline ? "mt-[11px] sm:mt-[18px]" : "mt-2"} />
      {text}
    </div>
  )
}
