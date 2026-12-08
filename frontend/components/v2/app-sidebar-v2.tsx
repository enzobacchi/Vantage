"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { useTheme } from "next-themes"
import {
  Banknote,
  ChartColumn,
  CheckSquare,
  Flag,
  House,
  Landmark,
  Link2,
  Mail,
  Plus,
  Settings,
  Target,
  Users,
  type LucideIcon,
} from "lucide-react"

import { AccountMenuContent, useAppShell } from "@/components/app-shell"
import { useNav } from "@/components/nav-context"
import { VantageMark } from "@/components/v2/vantage-mark"
import {
  DropdownMenu,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { V2_MENU, v2ActiveItem, viewHref, type V2MenuItem } from "@/lib/app-shell"

/**
 * One icon per v2 menu item, by id. The phone bar and its More sheet read it too
 * (`components/v2/phone/`); the sidebar draws the sub-items (Tasks, Log a gift, Grants)
 * without their icon.
 */
export const ICONS: Record<string, LucideIcon> = {
  home: House,
  donors: Users,
  tasks: CheckSquare,
  "major-gifts": Target,
  giving: Banknote,
  "log-gift": Plus,
  grants: Landmark,
  campaigns: Flag,
  mailings: Mail,
  reports: ChartColumn,
  connections: Link2,
  settings: Settings,
}

const hrefOf = (item: V2MenuItem) => (item.view ? viewHref(item.view) : (item.href ?? "/dashboard"))

const ROW =
  "h-11 cursor-pointer gap-3 rounded-xl px-3 text-base font-medium text-ink transition-colors duration-150 ease-out hover:bg-surface-2 hover:text-ink motion-reduce:transition-none [&>svg]:size-[18px] data-[active=true]:bg-indigo-soft data-[active=true]:font-semibold data-[active=true]:text-indigo-text data-[active=true]:hover:bg-indigo-soft data-[active=true]:hover:text-indigo-text"

const SUB_ROW =
  "h-9 cursor-pointer translate-x-0 rounded-xl px-3 text-sm text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 hover:text-ink motion-reduce:transition-none pointer-coarse:h-11 data-[active=true]:bg-transparent data-[active=true]:font-semibold data-[active=true]:text-indigo-text data-[active=true]:hover:bg-surface-2 data-[active=true]:hover:text-indigo-text"

export function AppSidebarV2(props: React.ComponentProps<typeof Sidebar>) {
  const { initials, org, user } = useAppShell()
  const pathname = usePathname()
  const search = useSearchParams().toString()
  const { setActiveViewOnly } = useNav()
  const { isMobile, setOpenMobile } = useSidebar()
  const { theme, setTheme } = useTheme()
  const current = v2ActiveItem(pathname, search)

  // Moving to a screen also closes the phone drawer; the view items update the nav state
  // the same way the v1 sidebar does (the link's own href does the navigation).
  const onNavigate = (item: V2MenuItem) => () => {
    if (item.view) setActiveViewOnly(item.view)
    if (isMobile) setOpenMobile(false)
  }

  // Under 768px the phone bar and its More sheet are the menu, so there is no drawer to open
  // (not even with the sidebar's keyboard shortcut).
  if (isMobile) return null

  const renderItem = (item: V2MenuItem) => {
    const Icon = ICONS[item.id]
    return (
      <SidebarMenuItem key={item.id}>
        <SidebarMenuButton asChild isActive={current === item.id} className={ROW}>
          <Link
            prefetch={false}
            href={hrefOf(item)}
            onClick={onNavigate(item)}
            aria-current={current === item.id ? "page" : undefined}
          >
            {Icon && <Icon strokeWidth={1.75} aria-hidden="true" />}
            <span>{item.label}</span>
          </Link>
        </SidebarMenuButton>
        {item.children && (
          <SidebarMenuSub className="mx-0 translate-x-0 gap-0.5 border-l-0 py-1 pr-0 pl-[30px]">
            {item.children.map((child) => (
              <SidebarMenuSubItem key={child.id}>
                <SidebarMenuSubButton asChild isActive={current === child.id} className={SUB_ROW}>
                  <Link
                    prefetch={false}
                    href={hrefOf(child)}
                    onClick={onNavigate(child)}
                    aria-current={current === child.id ? "page" : undefined}
                  >
                    <span>{child.label}</span>
                  </Link>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        )}
      </SidebarMenuItem>
    )
  }

  return (
    <Sidebar collapsible="offcanvas" {...props}>
      <SidebarHeader className="px-3.5 pt-5 pb-0">
        <Link
          prefetch={false}
          href="/dashboard"
          onClick={onNavigate({ id: "home", label: "Home", view: "dashboard" })}
          className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <VantageMark size={30} />
          <span className="text-[22px] leading-7 font-bold tracking-[-0.035em] text-ink">Vantage</span>
        </Link>
      </SidebarHeader>

      <SidebarContent className="gap-5 px-3.5 py-5">
        <nav aria-label="Main">
          <SidebarMenu className="gap-0.5">
            {V2_MENU.main.map((group, index) => (
              <React.Fragment key={group.map((item) => item.id).join("-")}>
                {index > 0 && <li aria-hidden="true" className="mx-3 my-2 h-px bg-border" />}
                {group.map(renderItem)}
              </React.Fragment>
            ))}
          </SidebarMenu>
        </nav>
        <div className="flex-1" />
        <nav aria-label="Setup">
          <SidebarMenu className="gap-0.5">{V2_MENU.setup.map(renderItem)}</SidebarMenu>
        </nav>
      </SidebarContent>

      <SidebarFooter className="px-3.5 pt-0 pb-5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-150 ease-out outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[state=open]:bg-surface-2 motion-reduce:transition-none"
            >
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-indigo-soft text-sm font-semibold text-indigo-text"
              >
                {initials}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate leading-5 font-semibold text-ink">{user.name}</span>
                <span className="truncate text-sm leading-5 text-ink-2">{org?.name ?? ""}</span>
              </span>
            </button>
          </DropdownMenuTrigger>
          <AccountMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
            side={isMobile ? "top" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-sm text-ink-2">Appearance</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
              <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </AccountMenuContent>
        </DropdownMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
