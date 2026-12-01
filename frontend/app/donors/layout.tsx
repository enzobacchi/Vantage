import { redirect } from "next/navigation"
import { getCurrentUserOrg } from "@/lib/auth"
import { getShellUi } from "@/lib/org-features/shell-ui"
import { UiScope } from "@/components/v2/ui-scope"

export default async function DonorsLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const userOrg = await getCurrentUserOrg()
  if (!userOrg) {
    redirect("/login?next=/donors")
  }
  const ui = await getShellUi(userOrg.orgId)
  return <UiScope ui={ui}>{children}</UiScope>
}
