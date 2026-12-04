"use client"

import { X } from "lucide-react"

import type { GiftDialogKind } from "@/components/v2/giving/gift-dialogs"
import { BTN_TEXT } from "@/components/v2/home/home-utils"

const ACTIONS: readonly { kind: GiftDialogKind; label: string }[] = [
  { kind: "fund", label: "Change fund" },
  { kind: "campaign", label: "Change campaign" },
  { kind: "category", label: "Change category" },
  { kind: "method", label: "Change how it was given" },
  { kind: "thank", label: "Mark thanked" },
  { kind: "clear", label: "Clear thanked" },
]

/** The bar above the list while gifts are ticked. */
export function GiftsBar({
  count,
  onAction,
  onClear,
}: {
  count: number
  onAction: (kind: GiftDialogKind) => void
  onClear: () => void
}) {
  return (
    <div
      role="region"
      aria-label="Actions for the selected gifts"
      data-testid="gifts-bar"
      className="flex flex-wrap items-center gap-x-1 gap-y-2 rounded-2xl border border-border bg-surface px-4 py-2"
    >
      <span data-testid="gifts-bar-count" aria-live="polite" className="mr-3 font-semibold text-ink">
        {count} selected
      </span>
      {ACTIONS.map((a) => (
        <button key={a.kind} type="button" data-testid={`gifts-bar-${a.kind}`} className={BTN_TEXT} onClick={() => onAction(a.kind)}>
          {a.label}
        </button>
      ))}
      <button type="button" data-testid="gifts-bar-untick" className={`${BTN_TEXT} ml-auto`} onClick={onClear}>
        <X aria-hidden="true" size={18} strokeWidth={1.5} />
        Clear
      </button>
    </div>
  )
}
