import { Suspense } from "react"
import { notFound } from "next/navigation"

import { GrantsSkeleton } from "@/components/v2/grants/grants-skeleton"
import { GrantsV2 } from "@/components/v2/grants/grants-v2"
import { getSessionContext } from "@/lib/auth"
import { shellUiOf } from "@/lib/org-features/shell-ui"

/** Experience v2 only: an organisation on v1 gets "not found" and downloads none of this screen. */
export default async function GrantsPage() {
  const userOrg = await getSessionContext()
  if (!userOrg) notFound()
  if (shellUiOf(userOrg.features) !== "v2") notFound()
  return (
    <Suspense fallback={<GrantsSkeleton />}>
      <GrantsV2 />
    </Suspense>
  )
}
