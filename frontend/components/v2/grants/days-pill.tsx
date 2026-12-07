import { Clock } from "lucide-react"

import { daysPill } from "@/lib/grants/due"

/** Outlined, never coloured. A late one carries a clock as well as the words. */
export function DaysPill({ dueOn, today }: { dueOn: string; today: string }) {
  const pill = daysPill(dueOn, today)
  return (
    <span
      data-testid="due-pill"
      className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-border-strong px-3 text-sm font-semibold text-ink"
    >
      {pill.late && <Clock aria-hidden="true" className="size-4" strokeWidth={1.75} />}
      {pill.text}
    </span>
  )
}
