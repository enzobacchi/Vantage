import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { getCurrentUserOrg } from "@/lib/auth"
import { hasAcceptedTerms } from "@/app/actions/legal"
import { hasCompletedOnboarding } from "@/app/actions/onboarding"
import { getOrgSubscription, resolveTrialLimits } from "@/lib/subscription"
import { getShellUi } from "@/lib/org-features/shell-ui"
import { LayoutRoot } from "@/components/layout-root"
import DashboardShell from "./dashboard-shell"

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const userOrg = await getCurrentUserOrg()
  if (!userOrg) {
    redirect("/login?next=/dashboard")
  }
  const [tosAccepted, onboardingDone, subscription, ui] = await Promise.all([
    hasAcceptedTerms(),
    hasCompletedOnboarding(),
    getOrgSubscription(userOrg.orgId),
    getShellUi(userOrg.orgId),
  ])
  // Set by the QuickBooks callback for a signed-out visitor; the frame claims it once (PendingOrgLinker).
  const pendingOrg = (await cookies()).has("qb_pending_org_id")
  const limits = resolveTrialLimits(subscription.planId, subscription.trialTier)
  const planSummary = {
    planName: limits.name,
    maxDonors: limits.maxDonors,
    maxAiInsightsPerMonth: limits.maxAiInsightsPerMonth,
    maxChatMessagesPerMonth: limits.maxChatMessagesPerMonth,
    isTrial: subscription.planId === "trial",
  }
  return (
    <LayoutRoot>
      <DashboardShell
        tosAccepted={tosAccepted}
        onboardingDone={onboardingDone}
        planSummary={planSummary}
        ui={ui}
        pendingOrg={pendingOrg}
      >
        {children}
      </DashboardShell>
    </LayoutRoot>
  )
}
