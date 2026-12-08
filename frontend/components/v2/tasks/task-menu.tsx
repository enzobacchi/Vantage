"use client"

import { MoreHorizontal, Pencil, Trash2 } from "lucide-react"

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { cn } from "@/lib/utils"

interface TaskMenuProps {
  taskText: string
  onEdit: () => void
  onDelete: () => void
  disabled?: boolean
}

const ITEM = "min-h-11 cursor-pointer gap-3 px-3 text-base text-ink"

/** The "More" button on a task row: Edit and Delete. */
export function TaskMenu({ taskText, onEdit, onDelete, disabled }: TaskMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="task-more"
          aria-label={`More for: ${taskText}`}
          disabled={disabled}
          className={cn(BTN_SECONDARY, "w-11 shrink-0 rounded-full px-0")}
        >
          <MoreHorizontal aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem data-testid="task-edit" className={ITEM} onSelect={onEdit}>
          <Pencil aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
          Edit
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="task-delete"
          className={cn(ITEM, "text-red focus:text-red [&_svg:not([class*='text-'])]:text-red")}
          onSelect={onDelete}
        >
          <Trash2 aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
