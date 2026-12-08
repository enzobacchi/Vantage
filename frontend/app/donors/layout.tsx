import { redirect } from "next/navigation"
import { getSessionContext } from "@/lib/auth"
import { shellUiOf } from "@/lib/org-features/shell-ui"
import { LayoutRoot } from "@/components/layout-root"
import { UiScope } from "@/components/v2/ui-scope"

export default async function DonorsLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const userOrg = await getSessionContext()
  if (!userOrg) {
    redirect("/login?next=/donors")
  }
  const ui = shellUiOf(userOrg.features)
  return (
    <LayoutRoot>
      <UiScope ui={ui}>{children}</UiScope>
    </LayoutRoot>
  )
}
