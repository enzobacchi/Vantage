"use client"

import * as React from "react"
import Link from "next/link"
import {
  EllipsisVertical,
  Moon,
  Plus,
  Search,
  Sun,
} from "lucide-react"
import { useTheme } from "next-themes"

import { AccountMenuContent, useAppShell } from "@/components/app-shell"
import { useCommandMenu } from "@/components/command-menu"
import { useQuickLog } from "@/components/touchpoints/quick-log"
import { useChatOverlay } from "@/components/chat/chat-provider"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { SidebarTrigger } from "@/components/ui/sidebar"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"

export function AppHeader() {
  const { setOpen: openCommandMenu } = useCommandMenu()
  const { open: openChat } = useChatOverlay()
  const quickLog = useQuickLog()
  const { user, userLoading: loading, initials, org, openFeedback } = useAppShell()
  const { setTheme, resolvedTheme } = useTheme()
  const [mounted, setMounted] = React.useState(false)

  const orgName = org?.name
  const isDark = mounted && resolvedTheme === "dark"

  React.useEffect(() => { setMounted(true) }, [])

  return (
      <header className="flex h-14 shrink-0 items-center border-b border-border/50 bg-background px-4 gap-3">
        <SidebarTrigger />
        {/* Logo */}
        <Link href="/dashboard" className="flex items-center shrink-0 mr-1">
          <img
            src={isDark ? "/vantage-wordmark-light.png" : "/vantage-wordmark-dark.png"}
            alt="Vantage"
            className="h-9 w-auto"
          />
        </Link>

        {/* Org name */}
        {orgName && (
          <span className="hidden sm:block text-sm text-muted-foreground border-l border-border pl-3 shrink-0 truncate max-w-48">
            {orgName}
          </span>
        )}

        <div className="flex-1" />

        {/* Quick log (design-partner feature) */}
        {quickLog.enabled && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                className="h-9 shrink-0 px-2.5 2xl:px-3"
                aria-label="Log touchpoint"
                onClick={() => quickLog.open()}
              >
                <Plus className="size-4" />
                <span className="hidden 2xl:inline">Log touchpoint</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="2xl:hidden">
              Log touchpoint
            </TooltipContent>
          </Tooltip>
        )}

        {/* Search */}
        <Button
          variant="outline"
          className="h-9 w-52 min-w-0 shrink justify-start text-muted-foreground bg-muted/30 border-border/60 shadow-none text-sm font-normal"
          onClick={() => openCommandMenu(true)}
        >
          <Search className="mr-2 size-4 shrink-0" />
          <span className="flex-1 text-left">Search...</span>
          <kbd className="pointer-events-none hidden h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium sm:flex">
            <span className="text-xs">⌘</span>K
          </kbd>
        </Button>

        {/* AI Chat */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              className="relative flex items-center justify-center size-10 rounded-lg hover:bg-muted/60 transition-colors"
              onClick={openChat}
              aria-label="Ask Scout, the Vantage Agent (⌘J)"
            >
              <img
                src="/vantage-icon.png"
                alt="Scout, the Vantage Agent"
                className="size-8 chat-logo-spin"
              />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            Ask Scout
            <kbd className="ml-1.5 pointer-events-none inline-flex h-4 select-none items-center gap-0.5 rounded border bg-muted px-1 font-mono text-[10px] font-medium">
              <span className="text-xs">⌘</span>J
            </kbd>
          </TooltipContent>
        </Tooltip>

        {/* Feedback */}
        <Button
          variant="ghost"
          size="sm"
          className="text-sm text-muted-foreground hover:text-foreground px-3"
          onClick={openFeedback}
        >
          Feedback
        </Button>

        {/* Theme toggle */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-8 shrink-0"
              onClick={() => setTheme(isDark ? "light" : "dark")}
              aria-label="Toggle theme"
            >
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {isDark ? "Light mode" : "Dark mode"}
          </TooltipContent>
        </Tooltip>

        {/* Profile */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="flex items-center gap-2 px-2 h-9 rounded-lg">
              <Avatar className="h-7 w-7 rounded-lg grayscale">
                <AvatarImage src={user.avatar || "/placeholder.svg"} alt={user.name} />
                <AvatarFallback className="rounded-lg text-xs">{initials}</AvatarFallback>
              </Avatar>
              <span className="hidden sm:block text-sm font-medium max-w-32 truncate">
                {loading ? "…" : user.name}
              </span>
              <EllipsisVertical className="size-4 text-muted-foreground shrink-0" />
            </Button>
          </DropdownMenuTrigger>
          <AccountMenuContent icons align="end" className="min-w-56 rounded-lg" sideOffset={4} />
        </DropdownMenu>
      </header>
  )
}
