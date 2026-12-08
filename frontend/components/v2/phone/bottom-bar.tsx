"use client"

import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { Ellipsis, PenLine } from "lucide-react"

import { useCommandMenu } from "@/components/command-menu"
import { useNav } from "@/components/nav-context"
import { ICONS } from "@/components/v2/app-sidebar-v2"
import { MoreSheet } from "@/components/v2/phone/more-sheet"
import { v2ActiveItem, type V2MenuItem } from "@/lib/app-shell"
import { barItems, menuHref, phoneBarCurrent } from "@/lib/phone/bar"
import { cn } from "@/lib/utils"

/** How many links sit before the round Capture button; the rest follow it. */
const BEFORE_CAPTURE = 2

const ITEM =
  "flex min-h-11 min-w-0 flex-1 cursor-pointer touch-manipulation flex-col items-center gap-1 rounded-xl text-sm leading-[18px] font-medium text-ink-2 outline-none transition-colors duration-150 ease-out active:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"
const ITEM_CURRENT = "font-bold text-indigo-text"
const ICON = "size-[22px] shrink-0"
const WORD = "max-w-full truncate"

/** The short line above the current item. It always takes its space, so nothing shifts. */
function Indicator({ on }: { on: boolean }) {
  return <span aria-hidden="true" className={cn("mb-1 h-[3px] w-6 rounded-[2px]", on ? "bg-indigo" : "bg-transparent")} />
}

/**
 * Experience v2 on a phone: the bar under the page, in place of the sidebar and the top
 * bar. Home, Donors, Capture, Giving, More (`design-system/vantage/pages/phone.md`).
 *
 * It is the last thing in the page column, in the normal flow: that column is one screen
 * tall and the page scrolls inside it, so the bar never covers a page's last row. Shown
 * under 768px by CSS only (`md:hidden`), so the server and the browser draw the same HTML.
 * Which item is lit comes from the sidebar's own rule, `v2ActiveItem`.
 */
export function PhoneBar() {
  const pathname = usePathname()
  const search = useSearchParams().toString()
  const { setActiveViewOnly } = useNav()
  const { setOpen } = useCommandMenu()

  const activeId = v2ActiveItem(pathname, search)
  const lit = phoneBarCurrent(activeId)
  const items = barItems()

  const link = (item: V2MenuItem) => {
    const Icon = ICONS[item.id]
    const current = lit === item.id
    return (
      <Link
        key={item.id}
        prefetch={false}
        href={menuHref(item)}
        // The view items update the nav state the way the sidebar does; the href does the moving.
        onClick={() => item.view && setActiveViewOnly(item.view)}
        aria-current={current ? "page" : undefined}
        data-bar-item={item.id}
        className={cn(ITEM, current && ITEM_CURRENT)}
      >
        <Indicator on={current} />
        {Icon && <Icon aria-hidden="true" className={ICON} strokeWidth={1.75} />}
        <span className={WORD}>{item.label}</span>
      </Link>
    )
  }

  return (
    <nav
      aria-label="Main"
      data-slot="phone-bar"
      className="relative z-20 flex shrink-0 items-end border-t border-border bg-background px-2 pb-[calc(12px_+_max(env(safe-area-inset-bottom),var(--phone-home-indicator,0px)))] md:hidden"
    >
      {items.slice(0, BEFORE_CAPTURE).map(link)}

      {/* Opens the one search window: find a person, tell Scout what happened, ask, log a touchpoint. */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        data-bar-item="capture"
        className="group -mt-[22px] flex min-w-0 flex-1 cursor-pointer touch-manipulation flex-col items-center gap-1 text-sm leading-[18px] font-semibold text-ink outline-none"
      >
        <span className="flex size-[52px] shrink-0 items-center justify-center rounded-full border-[3px] border-background bg-indigo text-on-indigo transition-opacity duration-150 ease-out group-active:opacity-90 group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-indigo motion-reduce:transition-none">
          <PenLine aria-hidden="true" className={ICON} strokeWidth={1.75} />
        </span>
        <span className={WORD}>Capture</span>
      </button>

      {items.slice(BEFORE_CAPTURE).map(link)}

      <MoreSheet activeId={activeId}>
        <button
          type="button"
          aria-current={lit === "more" ? "true" : undefined}
          data-bar-item="more"
          className={cn(ITEM, lit === "more" && ITEM_CURRENT)}
        >
          <Indicator on={lit === "more"} />
          <Ellipsis aria-hidden="true" className={ICON} strokeWidth={1.75} />
          <span className={WORD}>More</span>
        </button>
      </MoreSheet>
    </nav>
  )
}
