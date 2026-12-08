"use client"

/** The List / Map switch in the Donors header: two links in one group. Knows nothing about the map itself. */

import Link from "next/link"
import { List, Map } from "lucide-react"

import { useNav } from "@/components/nav-context"
import { LINK_FOCUS } from "@/components/v2/home/home-utils"
import { viewHref, type NavView } from "@/lib/app-shell"
import { cn } from "@/lib/utils"

const ITEMS: ReadonlyArray<{ id: "list" | "map"; view: NavView; label: string; Icon: typeof List }> = [
  { id: "list", view: "donor-crm", label: "List", Icon: List },
  { id: "map", view: "donor-map", label: "Map", Icon: Map },
]

export function ViewToggle({ current }: { current: "list" | "map" }) {
  const { setActiveViewOnly } = useNav()
  return (
    <div
      role="group"
      aria-label="View"
      data-testid="view-toggle"
      className="inline-flex h-11 items-center rounded-xl bg-surface-2 p-[3px]"
    >
      {ITEMS.map(({ id, view, label, Icon }) => {
        const on = current === id
        return (
          <Link
            prefetch={false}
            key={id}
            href={viewHref(view)}
            data-testid={`view-toggle-${id}`}
            aria-current={on ? "page" : undefined}
            onClick={() => setActiveViewOnly(view)}
            className={cn("flex h-11 items-center rounded-[10px] no-underline", LINK_FOCUS)}
          >
            <span
              className={cn(
                "inline-flex h-[38px] items-center gap-2 rounded-[10px] px-4 font-semibold transition-colors motion-reduce:transition-none",
                on ? "bg-background text-ink" : "text-ink-2 hover:text-ink"
              )}
            >
              <Icon aria-hidden="true" size={18} strokeWidth={1.75} />
              {label}
            </span>
          </Link>
        )
      })}
    </div>
  )
}
