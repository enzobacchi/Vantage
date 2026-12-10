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

/**
 * The dot where Scout is live (the panel, a quick answer, the top bar's button).
 * Resting it is the same 10px dot. While Scout thinks it splits into three that
 * circle, and they come back together when the first word arrives. With reduced
 * motion it fades instead. It takes the room of the resting dot, so nothing
 * around it moves. Styles: "Scout's live dot" in app/globals.css. The one
 * exception to MASTER.md's "colour and opacity only" motion rule; always shown
 * beside words that say what is happening.
 */
export function ScoutLiveDot({ thinking, className }: { thinking: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-slot="scout-live-dot"
      data-state={thinking ? "thinking" : "rest"}
      className={cn("scout-live-dot", className)}
    >
      <i />
      <i />
      <i />
    </span>
  )
}
