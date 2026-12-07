import { Suspense } from "react"
import { notFound } from "next/navigation"

import { GrantsSkeleton } from "@/components/v2/grants/grants-skeleton"
import { GrantsV2 } from "@/components/v2/grants/grants-v2"
import { getCurrentUserOrg } from "@/lib/auth"
import { getShellUi } from "@/lib/org-features/shell-ui"

/** Experience v2 only: an organisation on v1 gets "not found" and downloads none of this screen. */
export default async function GrantsPage() {
  const userOrg = await getCurrentUserOrg()
  if (!userOrg) notFound()
  if ((await getShellUi(userOrg.orgId)) !== "v2") notFound()
  return (
    <Suspense fallback={<GrantsSkeleton />}>
      <GrantsV2 />
    </Suspense>
  )
}
