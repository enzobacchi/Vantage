"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import {
  Banknote,
  Building2,
  CheckSquare,
  ChevronRight,
  DollarSign,
  LayoutDashboard,
  Map,
  FileText,
  Settings,
  Sparkles,
  Target,
  Users,
} from "lucide-react"

import { AccountMenuContent, useAppShell } from "@/components/app-shell"
import { useChatOverlay } from "@/components/chat/chat-provider"
import { useNav } from "@/components/nav-context"
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { DropdownMenu, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import { viewHref } from "@/lib/app-shell"

function SidebarLogo({ logoUrl, alt }: { logoUrl: string | null | undefined; alt: string }) {
  const [useFallback, setUseFallback] = React.useState(false)
  const showCustomLogo = logoUrl && !useFallback
  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg">
      {showCustomLogo ? (
        <img
          src={logoUrl}
          alt={alt}
          className="h-8 w-8 object-contain"
          onError={() => setUseFallback(true)}
        />
      ) : (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
          <Building2 className="size-5 text-muted-foreground" strokeWidth={1.5} />
        </div>
      )}
    </div>
  )
}

export function AppSidebar(props: React.ComponentProps<typeof Sidebar>) {
  const { user, initials, org } = useAppShell()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { setActiveViewOnly } = useNav()
  const { open: openChat } = useChatOverlay()
  const { isMobile, state: sidebarState } = useSidebar()

  const isDonorCRMActive =
    (pathname === "/dashboard" && searchParams.get("view") === "donor-crm") ||
    (pathname === "/dashboard" && searchParams.get("view") === "tasks") ||
    pathname.startsWith("/dashboard/donors/")

  const isDonationsActive =
    (pathname === "/dashboard" && searchParams.get("view") === "donations") ||
    pathname === "/dashboard/donations/entry"

  // Use controlled state for collapsibles to avoid hydration mismatch.
  // Start closed (consistent server/client), then open the active section after mount.
  const [crmOpen, setCrmOpen] = React.useState(false)
  const [donationsOpen, setDonationsOpen] = React.useState(false)

  React.useEffect(() => {
    setCrmOpen(isDonorCRMActive)
    setDonationsOpen(isDonationsActive)
  }, [isDonorCRMActive, isDonationsActive])

  const isActive = (view: string | null, url?: string) => {
    if (url) {
      return pathname === url
    }
    if (view === "dashboard") {
      return pathname === "/dashboard" && !searchParams.get("view")
    }
    return pathname === "/dashboard" && searchParams.get("view") === view
  }

  return (
    <>
      <Sidebar collapsible="icon" {...props}>
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" asChild>
                <Link prefetch={false} href="/dashboard" className="flex items-center gap-2">
                  <SidebarLogo
                    logoUrl={org?.logo_url}
                    alt={org?.name ?? "Organization"}
                  />
                  {sidebarState !== "collapsed" && (
                    <span className="truncate font-semibold">
                      {org?.name?.trim() || "Vantage"}
                    </span>
                  )}
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Platform</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    tooltip="Dashboard"
                    isActive={isActive("dashboard")}
                    asChild
                  >
                    <Link
                      prefetch={false}
                      href={viewHref("dashboard")}
                      onClick={() => setActiveViewOnly("dashboard")}
                    >
                      <LayoutDashboard />
                      <span>Dashboard</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>

                <Collapsible
                  open={crmOpen}
                  onOpenChange={setCrmOpen}
                  className="group/collapsible"
                >
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton tooltip="Donor CRM">
                        <Users />
                        <span>Donor CRM</span>
                        <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        <SidebarMenuSubItem>
                          <SidebarMenuSubButton
                            asChild
                            isActive={isActive("donor-crm")}
                          >
                            <Link
                              prefetch={false}
                              href={viewHref("donor-crm")}
                              onClick={() => setActiveViewOnly("donor-crm")}
                            >
                              <Users />
                              <span>All Donors</span>
                            </Link>
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                        <SidebarMenuSubItem>
                          <SidebarMenuSubButton
                            asChild
                            isActive={isActive("tasks")}
                          >
                            <Link
                              prefetch={false}
                              href={viewHref("tasks")}
                              onClick={() => setActiveViewOnly("tasks")}
                            >
                              <CheckSquare />
                              <span>Tasks</span>
                            </Link>
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>

                <SidebarMenuItem>
                  <SidebarMenuButton
                    tooltip="Donor Map"
                    isActive={isActive("donor-map")}
                    asChild
                  >
                    <Link
                      prefetch={false}
                      href={viewHref("donor-map")}
                      onClick={() => setActiveViewOnly("donor-map")}
                    >
                      <Map />
                      <span>Donor Map</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>

                <Collapsible
                  open={donationsOpen}
                  onOpenChange={setDonationsOpen}
                  className="group/collapsible"
                >
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton tooltip="Donations">
                        <Banknote />
                        <span>Donations</span>
                        <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        <SidebarMenuSubItem>
                          <SidebarMenuSubButton
                            asChild
                            isActive={isActive("donations")}
                          >
                            <Link
                              prefetch={false}
                              href={viewHref("donations")}
                              onClick={() => setActiveViewOnly("donations")}
                            >
                              <Banknote />
                              <span>View Donations</span>
                            </Link>
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                        <SidebarMenuSubItem>
                          <SidebarMenuSubButton
                            asChild
                            isActive={pathname === "/dashboard/donations/entry"}
                          >
                            <Link prefetch={false} href="/dashboard/donations/entry">
                              <DollarSign />
                              <span>Log Donation</span>
                            </Link>
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    tooltip="Pipeline"
                    isActive={pathname === "/dashboard/pipeline"}
                    asChild
                  >
                    <Link prefetch={false} href="/dashboard/pipeline">
                      <Target />
                      <span>Pipeline</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    tooltip="Saved Reports"
                    isActive={isActive("saved-reports")}
                    asChild
                  >
                    <Link
                      prefetch={false}
                      href={viewHref("saved-reports")}
                      onClick={() => setActiveViewOnly("saved-reports")}
                    >
                      <FileText />
                      <span>Saved Reports</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    tooltip="Scout · Vantage Agent"
                    onClick={openChat}
                  >
                    <Sparkles />
                    <span>Scout</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          <div className="flex-1" />
          <div className="border-t border-sidebar-border my-1 group-data-[collapsible=icon]:mx-2" />
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton tooltip="Settings" asChild>
                    <Link prefetch={false} href={viewHref("settings")}>
                      <Settings />
                      <span>Settings</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <SidebarMenuButton
                    size="lg"
                    className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                  >
                    <Avatar className="h-8 w-8 rounded-lg">
                      <AvatarImage
                        src={user.avatar || "/placeholder.svg"}
                        alt={user.name}
                      />
                      <AvatarFallback className="rounded-lg">
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div className="grid flex-1 text-left text-sm leading-tight">
                      <span className="truncate font-medium">{user.name}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {user.email}
                      </span>
                    </div>
                  </SidebarMenuButton>
                </DropdownMenuTrigger>
                <AccountMenuContent
                  className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
                  side={isMobile ? "bottom" : "right"}
                  align="end"
                  sideOffset={4}
                />
              </DropdownMenu>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>

        <SidebarRail />
      </Sidebar>
    </>
  )
}
