import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"
import { getSessionContext } from "@/lib/auth"
import { FIXED_READER_HEADER } from "@/lib/capture/test-stand-in"
import { shellSessionOf } from "@/lib/shell-session"
import { hasAcceptedTerms } from "@/app/actions/legal"
import { hasCompletedOnboarding } from "@/app/actions/onboarding"
import { getOrgSubscription, resolveTrialLimits } from "@/lib/subscription"
import { shellUiOf } from "@/lib/org-features/shell-ui"
import { LayoutRoot } from "@/components/layout-root"
import DashboardShell from "./dashboard/dashboard-shell"

/**
 * The one frame around every signed-in screen: `/dashboard/**` and `/settings`. Both sit in this
 * route group, so moving between them keeps the frame mounted (Scout's answer keeps streaming, the
 * capture window and the sidebar stay as they were) and the addresses do not change. Settings used
 * to mount a second frame of its own (Slice 3a, 2026-12-10).
 *
 * The login page reads no `next` address, so every signed-out visitor goes to plain `/login`.
 */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const userOrg = await getSessionContext()
  if (!userOrg) {
    redirect("/login")
  }
  const [tosAccepted, onboardingDone, subscription] = await Promise.all([
    hasAcceptedTerms(),
    hasCompletedOnboarding(),
    // The plan only feeds the welcome window's plan lines: if it cannot be
    // read, the app still opens and those lines are left out (Enzo, 2026-12-08).
    getOrgSubscription(userOrg.orgId).catch((error: unknown) => {
      console.error("[app/layout] subscription read failed", error)
      return null
    }),
  ])
  const ui = shellUiOf(userOrg.features)
  const session = shellSessionOf(userOrg, (await headers()).get(FIXED_READER_HEADER))
  // Set by the QuickBooks callback for a signed-out visitor; the frame claims it once (PendingOrgLinker).
  const pendingOrg = (await cookies()).has("qb_pending_org_id")
  const limits = subscription && resolveTrialLimits(subscription.planId, subscription.trialTier)
  const planSummary =
    subscription && limits
      ? {
          planName: limits.name,
          maxDonors: limits.maxDonors,
          maxAiInsightsPerMonth: limits.maxAiInsightsPerMonth,
          maxChatMessagesPerMonth: limits.maxChatMessagesPerMonth,
          isTrial: subscription.planId === "trial",
        }
      : undefined
  return (
    <LayoutRoot>
      <DashboardShell
        tosAccepted={tosAccepted}
        onboardingDone={onboardingDone}
        planSummary={planSummary}
        ui={ui}
        session={session}
        pendingOrg={pendingOrg}
      >
        {children}
      </DashboardShell>
    </LayoutRoot>
  )
}
