"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { useTheme } from "next-themes"
import { Bell, CircleUser, LogOut, MessageCircle, X, type LucideIcon } from "lucide-react"

import { useAppShell } from "@/components/app-shell"
import { useNav } from "@/components/nav-context"
import { MENU_ICONS } from "@/components/v2/phone/menu-icons"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import type { V2MenuItem } from "@/lib/app-shell"
import { menuHref, moreGroups } from "@/lib/phone/bar"

/** From this width the sidebar is back, so an open sheet closes. Tailwind's `md`. */
const WIDE_QUERY = "(min-width: 768px)"

const ROW =
  "flex min-h-12 w-full cursor-pointer touch-manipulation items-center gap-3 px-5 text-left text-base font-medium text-ink outline-none transition-colors duration-150 ease-out hover:bg-surface-2 active:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none aria-[current=page]:bg-indigo-soft aria-[current=page]:font-semibold aria-[current=page]:text-indigo-text"
const ROW_ICON = "size-5 shrink-0 text-ink-2 [[aria-current=page]>&]:text-indigo-text"
const CHOICE =
  "h-11 min-w-11 cursor-pointer touch-manipulation rounded-xl px-3 text-sm font-medium text-ink-2 outline-none transition-colors duration-150 ease-out hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none aria-pressed:bg-indigo-soft aria-pressed:font-semibold aria-pressed:text-indigo-text"

const THEMES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const

function Rule() {
  return <div aria-hidden="true" className="mx-5 my-2 h-px bg-border" />
}

function RowIcon({ icon: Icon }: { icon: LucideIcon | undefined }) {
  // A menu item with no icon keeps its label lined up with the others.
  if (!Icon) return <span aria-hidden="true" className="size-5 shrink-0" />
  return <Icon aria-hidden="true" className={ROW_ICON} strokeWidth={1.75} />
}

/**
 * "More" on the phone bar: a sheet from the bottom with every screen that is not on the
 * bar (read from the v2 menu, so a new screen appears by itself), then Connections and
 * Settings, then the account. `children` is the bar's More button, which opens it.
 *
 * One window at a time: My profile and Help & feedback close the sheet first and open
 * their window once it has gone, with focus already back on More.
 */
export function MoreSheet({ activeId, children }: { activeId: string | null; children: React.ReactNode }) {
  const { user, initials, org, openProfile, openFeedback, openNotifications, logOut } = useAppShell()
  const { setActiveViewOnly } = useNav()
  const { theme, setTheme } = useTheme()
  const appearanceId = React.useId()

  // The sheet is open only for the address it was opened on, so moving to another screen
  // (a row, Back, Forward) closes it. The stale address is cleared here, while rendering,
  // so coming Back to that screen later does not open the sheet again by itself.
  const pathname = usePathname()
  const search = useSearchParams().toString()
  const address = `${pathname}?${search}`
  const [openedAt, setOpenedAt] = React.useState<string | null>(null)
  if (openedAt !== null && openedAt !== address) setOpenedAt(null)
  const open = openedAt === address
  const close = () => setOpenedAt(null)

  React.useEffect(() => {
    const wide = window.matchMedia(WIDE_QUERY)
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setOpenedAt(null)
    }
    wide.addEventListener("change", onChange)
    return () => wide.removeEventListener("change", onChange)
  }, [])

  /** A window to open once the sheet has gone. */
  const afterClose = React.useRef<(() => void) | null>(null)
  const closeThen = (run: () => void) => {
    afterClose.current = run
    close()
  }

  const groups = moreGroups()

  const screen = (item: V2MenuItem) => (
    <li key={item.id}>
      <Link
        href={menuHref(item)}
        onClick={() => {
          if (item.view) setActiveViewOnly(item.view)
          close()
        }}
        aria-current={activeId === item.id ? "page" : undefined}
        data-more-item={item.id}
        className={ROW}
      >
        <RowIcon icon={MENU_ICONS[item.id]} />
        <span className="min-w-0 truncate">{item.label}</span>
      </Link>
    </li>
  )

  return (
    <Sheet open={open} onOpenChange={(next) => setOpenedAt(next ? address : null)}>
      <SheetTrigger asChild>{children}</SheetTrigger>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        data-testid="more-sheet"
        // Runs once the sheet has left the page; Radix then puts focus back on More, and a
        // window opened here takes it from there and hands it back to More when it closes.
        onCloseAutoFocus={() => {
          const run = afterClose.current
          afterClose.current = null
          run?.()
        }}
        className="max-h-[85dvh] gap-0 rounded-t-[20px] border-border p-0 text-ink motion-reduce:data-[state=closed]:animate-none motion-reduce:data-[state=open]:animate-none"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 pt-3 pr-3 pb-1 pl-5">
          <SheetTitle className="text-lg leading-7 font-bold text-ink">More</SheetTitle>
          <SheetClose asChild>
            <button
              type="button"
              aria-label="Close"
              className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"
            >
              <X aria-hidden="true" className="size-5" strokeWidth={1.75} />
            </button>
          </SheetClose>
        </div>
        <SheetDescription className="sr-only">Other screens, settings and your account.</SheetDescription>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(16px,env(safe-area-inset-bottom))]">
          <nav aria-label="More screens">
            {groups.map((group, index) => (
              <React.Fragment key={group.map((item) => item.id).join("-")}>
                {index > 0 && <Rule />}
                <ul className="m-0 list-none p-0">{group.map(screen)}</ul>
              </React.Fragment>
            ))}
          </nav>

          {groups.length > 0 && <Rule />}

          <div data-testid="more-you" className="flex items-center gap-3 px-5 py-2">
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-indigo-soft text-sm font-semibold text-indigo-text"
            >
              {initials}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate leading-5 font-semibold text-ink">{user.name}</span>
              <span className="truncate text-sm leading-5 text-ink-2">{org?.name ?? ""}</span>
            </span>
          </div>

          <button type="button" onClick={() => closeThen(openProfile)} className={ROW}>
            <RowIcon icon={CircleUser} />
            My profile
          </button>
          <button
            type="button"
            onClick={() => {
              close()
              openNotifications()
            }}
            className={ROW}
          >
            <RowIcon icon={Bell} />
            Notifications
          </button>
          <button type="button" onClick={() => closeThen(openFeedback)} className={ROW}>
            <RowIcon icon={MessageCircle} />
            Help &amp; feedback
          </button>

          <div
            role="group"
            aria-labelledby={appearanceId}
            className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 py-1 pr-4 pl-5"
          >
            <span id={appearanceId} className="min-w-0 flex-1 font-medium text-ink">
              Appearance
            </span>
            <div className="flex gap-1">
              {THEMES.map((choice) => (
                <button
                  key={choice.value}
                  type="button"
                  aria-pressed={(theme ?? "system") === choice.value}
                  onClick={() => setTheme(choice.value)}
                  className={CHOICE}
                >
                  {choice.label}
                </button>
              ))}
            </div>
          </div>

          <Rule />

          <button
            type="button"
            onClick={() => {
              close()
              void logOut()
            }}
            className={ROW}
          >
            <RowIcon icon={LogOut} />
            Log out
          </button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
