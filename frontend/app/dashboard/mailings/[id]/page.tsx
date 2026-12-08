import { Suspense } from "react"
import { notFound } from "next/navigation"

import { EditorSkeleton } from "@/components/v2/mailings/editor-skeleton"
import { MailingEditorV2 } from "@/components/v2/mailings/mailing-editor-v2"
import { getSessionContext } from "@/lib/auth"
import { shellUiOf } from "@/lib/org-features/shell-ui"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Experience v2 only: an organisation on v1 gets "not found" and downloads none of this screen. */
export default async function MailingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const userOrg = await getSessionContext()
  if (!userOrg) notFound()
  if (shellUiOf(userOrg.features) !== "v2") notFound()
  return (
    <Suspense fallback={<EditorSkeleton />}>
      <MailingEditorV2 id={id} />
    </Suspense>
  )
}
