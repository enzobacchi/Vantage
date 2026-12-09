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
import DashboardShell from "./dashboard-shell"

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const userOrg = await getSessionContext()
  if (!userOrg) {
    redirect("/login?next=/dashboard")
  }
  const [tosAccepted, onboardingDone, subscription] = await Promise.all([
    hasAcceptedTerms(),
    hasCompletedOnboarding(),
    // The plan only feeds the welcome window's plan lines: if it cannot be
    // read, the app still opens and those lines are left out (Enzo, 2026-12-08).
    getOrgSubscription(userOrg.orgId).catch((error: unknown) => {
      console.error("[dashboard/layout] subscription read failed", error)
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
