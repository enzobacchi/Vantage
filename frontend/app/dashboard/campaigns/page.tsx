import { Suspense } from "react"
import { notFound } from "next/navigation"

import { CampaignsSkeleton } from "@/components/v2/campaigns/campaigns-skeleton"
import { CampaignsV2 } from "@/components/v2/campaigns/campaigns-v2"
import { getCurrentUserOrg } from "@/lib/auth"
import { getShellUi } from "@/lib/org-features/shell-ui"

/** Experience v2 only: an organisation on v1 gets "not found" and downloads none of this screen. */
export default async function CampaignsPage() {
  const userOrg = await getCurrentUserOrg()
  if (!userOrg) notFound()
  if ((await getShellUi(userOrg.orgId)) !== "v2") notFound()
  return (
    <Suspense fallback={<CampaignsSkeleton />}>
      <CampaignsV2 />
    </Suspense>
  )
}
