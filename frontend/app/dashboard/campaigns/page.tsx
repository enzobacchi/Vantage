import { Suspense } from "react"
import { notFound } from "next/navigation"

import { CampaignsSkeleton } from "@/components/v2/campaigns/campaigns-skeleton"
import { CampaignsV2 } from "@/components/v2/campaigns/campaigns-v2"
import { getSessionContext } from "@/lib/auth"
import { shellUiOf } from "@/lib/org-features/shell-ui"

/** Experience v2 only: an organisation on v1 gets "not found" and downloads none of this screen. */
export default async function CampaignsPage() {
  const userOrg = await getSessionContext()
  if (!userOrg) notFound()
  if (shellUiOf(userOrg.features) !== "v2") notFound()
  return (
    <Suspense fallback={<CampaignsSkeleton />}>
      <CampaignsV2 />
    </Suspense>
  )
}
