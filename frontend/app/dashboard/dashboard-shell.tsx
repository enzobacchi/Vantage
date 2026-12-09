"use client"

import React from "react"

import { AppHeader } from "@/components/app-header"
import { AppShellProvider } from "@/components/app-shell"
import { cn } from "@/lib/utils"
import { UiScope } from "@/components/v2/ui-scope"
import type { ShellUi } from "@/lib/app-shell"
import type { ShellSession } from "@/lib/shell-session"
import { QuickLogProvider } from "@/components/touchpoints/quick-log"
import { AppSidebar } from "@/components/app-sidebar"
import { AppHeaderV2 } from "@/components/v2/app-header-v2"
import { AppSidebarV2 } from "@/components/v2/app-sidebar-v2"
import { PhoneBar } from "@/components/v2/phone/bottom-bar"
import { ChatBar } from "@/components/chat/chat-bar"
import { ChatOverlay } from "@/components/chat/chat-overlay"
import { ChatProvider } from "@/components/chat/chat-provider"
import {
  CommandMenu,
  CommandMenuProvider,
} from "@/components/command-menu"
import { DonorPopupProvider } from "@/components/donors/donor-popup"
import { NavProvider } from "@/components/nav-context"
import { OnboardingWizard } from "@/components/onboarding-wizard"
import { PendingOrgLinker } from "@/components/pending-org-linker"
import { TosAcceptanceDialog } from "@/components/tos-acceptance-dialog"
import { StripeCheckoutLinker } from "@/components/stripe-checkout-linker"
import { QuickBooksReconnectBanner } from "@/components/quickbooks-reconnect-banner"
import { UsageAlertBanner } from "@/components/usage-alert-banner"
import {
  SidebarInset,
  SidebarProvider,
} from "@/components/ui/sidebar"
import { useAutoSync } from "@/hooks/use-auto-sync"

function AutoSyncTrigger() {
  useAutoSync()
  return null
}

/**
 * Renders the page. `children` comes from the server payload and can still be
 * loading when the browser hydrates; it must not be the direct child of a DOM
 * element. React 19.2 then re-runs that element, claims the server HTML one
 * level too deep and fails hydration ("Hydration failed ..."). Inside a
 * component the wait and re-run are safe. Adds no DOM.
 */
function PageSlot({ children }: { children: React.ReactNode }) {
  return children
}

export type PlanSummary = {
  planName: string
  maxDonors: number
  maxAiInsightsPerMonth: number
  maxChatMessagesPerMonth: number
  isTrial: boolean
}

export default function DashboardShell({
  children,
  tosAccepted = true,
  onboardingDone = true,
  planSummary,
  ui = "v1",
  session,
  pendingOrg = false,
}: {
  children: React.ReactNode
  tosAccepted?: boolean
  onboardingDone?: boolean
  planSummary?: PlanSummary
  ui?: ShellUi
  /** Organisation name and logo, quick log and voice, from the layout's session lookup. */
  session?: ShellSession
  /** A QuickBooks organisation is waiting to be linked to this user (dashboard layout). */
  pendingOrg?: boolean
}) {
  return (
    <UiScope ui={ui}>
      <AutoSyncTrigger />
      {pendingOrg && <PendingOrgLinker />}
      <StripeCheckoutLinker />
      <TosAcceptanceDialog open={!tosAccepted} />
      <NavProvider>
        <AppShellProvider ui={ui} org={session?.org} captureVoice={session?.captureVoice ?? false}>
        <SidebarProvider
          defaultOpen={true}
          style={
            {
              "--sidebar-width": ui === "v2" ? "14.5rem" : "16rem",
              "--sidebar-width-icon": "3.5rem",
            } as React.CSSProperties
          }
        >
        <CommandMenuProvider>
        <QuickLogProvider enabled={session?.quickLog.enabled ?? false}>
        <ChatProvider>
        <DonorPopupProvider>
          {ui === "v2" ? <AppSidebarV2 /> : <AppSidebar />}
          {/* v2: the column may shrink, so a wide table scrolls inside it instead of widening the page.
              It is also held to the window's height, so the content area below scrolls rather than the
              window: that keeps the header in place and lets `sticky` parts of a page (the Mailings
              preview) stay in view. */}
          <SidebarInset className={ui === "v2" ? "h-svh min-w-0" : undefined}>
            {ui === "v2" ? <AppHeaderV2 /> : <AppHeader />}
            <QuickBooksReconnectBanner />
            <UsageAlertBanner />
            {/* v2: `relative` so absolutely placed parts of a page (screen-reader-only labels) scroll and
                clip with it instead of stretching the window. Under 768px it ends with 12px of extra room,
                so a page's last row clears the Capture button, which stands 18px above the phone bar. */}
            <div
              data-slot={ui === "v2" ? "page-scroll" : undefined}
              className={cn(
                "flex min-h-0 flex-1 flex-col overflow-auto bg-background",
                ui === "v2" && "relative max-md:after:h-3 max-md:after:shrink-0 max-md:after:content-['']"
              )}
            >
              <PageSlot>{children}</PageSlot>
            </div>
            {/* v2 on a phone: the bar sits under the scrolling area, in the flow, so it never covers the page. */}
            {ui === "v2" && <PhoneBar />}
          </SidebarInset>
          {ui !== "v2" && <ChatBar />}
          <ChatOverlay />
          <CommandMenu />
          {/* Wizard lives inside ChatProvider so its seed-prompt chips can call useChatOverlay().
              v1 only: in v2, Home's "Getting set up" is the first-run guide. */}
          {tosAccepted && ui !== "v2" && <OnboardingWizard open={!onboardingDone} planSummary={planSummary} />}
        </DonorPopupProvider>
        </ChatProvider>
        </QuickLogProvider>
        </CommandMenuProvider>
      </SidebarProvider>
        </AppShellProvider>
    </NavProvider>
    </UiScope>
  )
}
