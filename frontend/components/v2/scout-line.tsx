import type { ReactNode } from "react"

import { ScoutDot } from "@/components/v2/scout-dot"
import { cn } from "@/lib/utils"

interface ScoutLineProps {
  children: ReactNode
  /** Show Scout's marigold dot to the left of the first line. */
  dot?: boolean
  /** "line" for a sentence in a row, "summary" for the one sentence that leads a panel, "headline" for the page's greeting. */
  size?: "line" | "summary" | "headline"
  as?: "p" | "h1"
  className?: string
  "data-testid"?: string
}

type Size = NonNullable<ScoutLineProps["size"]>

const TEXT: Record<Size, string> = {
  line: "max-w-[58ch] text-[17px] leading-[27px]",
  summary: "text-[18px] leading-7 sm:text-[22px] sm:leading-[34px]",
  headline:
    "max-w-[22ch] text-[28px] leading-9 font-normal tracking-[-0.015em] text-balance sm:text-[40px] sm:leading-[50px]",
}

/** Puts the dot on the middle of the first line of text. */
const DOT_OFFSET: Record<Size, string> = {
  line: "mt-2",
  summary: "mt-[9px] sm:mt-3",
  headline: "mt-[11px] sm:mt-[18px]",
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
    <Tag data-testid={testId} className={cn("font-scout m-0 text-ink", TEXT[size], !dot && className)}>
      {children}
    </Tag>
  )
  if (!dot) return text
  return (
    <div className={cn("flex min-w-0 gap-3 sm:gap-4", className)}>
      <ScoutDot size={headline ? 14 : 10} className={DOT_OFFSET[size]} />
      {text}
    </div>
  )
}
