import { Suspense } from "react"
import { notFound } from "next/navigation"

import { MailingsSkeleton } from "@/components/v2/mailings/mailings-skeleton"
import { MailingsV2 } from "@/components/v2/mailings/mailings-v2"
import { getCurrentUserOrg } from "@/lib/auth"
import { getShellUi } from "@/lib/org-features/shell-ui"

/** Experience v2 only: an organisation on v1 gets "not found" and downloads none of this screen. */
export default async function MailingsPage() {
  const userOrg = await getCurrentUserOrg()
  if (!userOrg) notFound()
  if ((await getShellUi(userOrg.orgId)) !== "v2") notFound()
  return (
    <Suspense fallback={<MailingsSkeleton />}>
      <MailingsV2 />
    </Suspense>
  )
}
