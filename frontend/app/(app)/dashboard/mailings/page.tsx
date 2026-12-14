import { Suspense } from "react"
import { notFound } from "next/navigation"

import { MailingsSkeleton } from "@/components/v2/mailings/mailings-skeleton"
import { MailingsV2 } from "@/components/v2/mailings/mailings-v2"
import { getSessionContext } from "@/lib/auth"
import { shellUiOf } from "@/lib/org-features/shell-ui"

/** Experience v2 only: an organisation on v1 gets "not found" and downloads none of this screen. */
export default async function MailingsPage() {
  const userOrg = await getSessionContext()
  if (!userOrg) notFound()
  if (shellUiOf(userOrg.features) !== "v2") notFound()
  return (
    <Suspense fallback={<MailingsSkeleton />}>
      <MailingsV2 />
    </Suspense>
  )
}
