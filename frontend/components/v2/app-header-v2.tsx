"use client"

import { CaptureBar } from "@/components/v2/capture-bar"
import { HeaderActions } from "@/components/v2/frame-extras/header-actions"
import { SidebarTrigger } from "@/components/ui/sidebar"

/** Experience v2 top bar: the capture bar, centred; on a phone the menu button sits beside it. */
export function AppHeaderV2() {
  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-border bg-background px-4 py-4 md:px-10">
      <SidebarTrigger className="size-11 shrink-0 cursor-pointer text-ink-2 hover:bg-surface-2 hover:text-ink md:hidden" />
      <div className="flex min-w-0 flex-1 justify-center">
        <CaptureBar />
      </div>
      <HeaderActions />
    </header>
  )
}
