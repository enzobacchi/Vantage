"use client"

import { MoreHorizontal } from "lucide-react"

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

export interface RowAction {
  label: string
  onSelect: () => void
  /** Removing: shown in red. */
  danger?: boolean
}

/** The "More for …" menu on a history or coming-up row. `name` is the row's title, or "this payment". */
export function RowMenu({ name, actions, disabled }: { name: string; actions: RowAction[]; disabled?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="row-menu"
          aria-label={`More for ${name}`}
          disabled={disabled}
          className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
        >
          <MoreHorizontal aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {actions.map((a) => (
          <DropdownMenuItem
            key={a.label}
            className={`min-h-11 cursor-pointer ${a.danger ? "text-red focus:text-red" : ""}`}
            onSelect={a.onSelect}
          >
            {a.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
