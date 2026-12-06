import { redirect } from "next/navigation"
import { getCurrentUserOrg } from "@/lib/auth"
import { getShellUi } from "@/lib/org-features/shell-ui"
import DashboardShell from "@/app/dashboard/dashboard-shell"
import { LayoutRoot } from "@/components/layout-root"
import { Separator } from "@/components/ui/separator"

export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const userOrg = await getCurrentUserOrg()
  if (!userOrg) {
    redirect("/login?next=/settings")
  }
  const ui = await getShellUi(userOrg.orgId)
  // v2: the page draws its own heading (Connections has none of Settings'), see app/settings/page.tsx.
  if (ui === "v2") {
    return (
      <LayoutRoot>
        <DashboardShell ui={ui}>{children}</DashboardShell>
      </LayoutRoot>
    )
  }
  return (
    <LayoutRoot>
      <DashboardShell ui={ui}>
        <div className="flex flex-1 flex-col">
          <header className="px-4 lg:px-6 pt-6">
            <h2 className="text-xl font-semibold">Settings</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Manage your account settings and set e-mail preferences.
            </p>
            <Separator className="mt-6" />
          </header>
          <div className="flex-1 px-4 lg:px-6 pt-6 pb-8">
            {children}
          </div>
        </div>
      </DashboardShell>
    </LayoutRoot>
  )
}
