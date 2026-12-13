import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { getSessionContext } from "@/lib/auth"
import { FIXED_READER_HEADER } from "@/lib/capture/test-stand-in"
import { shellSessionOf } from "@/lib/shell-session"
import { shellUiOf } from "@/lib/org-features/shell-ui"
import DashboardShell from "@/app/dashboard/dashboard-shell"
import { LayoutRoot } from "@/components/layout-root"
import { Separator } from "@/components/ui/separator"

// Bringing in a spreadsheet runs from this page, a batch of rows per server action. A batch
// reads the whole organisation, looks addresses up for the map and writes hundreds of rows,
// so it gets the same minute the sync and export routes have. (The page itself is a client
// component, where this setting has no effect; the layout is where it counts.)
export const maxDuration = 60

export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const userOrg = await getSessionContext()
  if (!userOrg) {
    redirect("/login?next=/settings")
  }
  const ui = shellUiOf(userOrg.features)
  const session = shellSessionOf(userOrg, (await headers()).get(FIXED_READER_HEADER))
  // v2: the page draws its own heading (Connections has none of Settings'), see app/settings/page.tsx.
  if (ui === "v2") {
    return (
      <LayoutRoot>
        <DashboardShell ui={ui} session={session}>{children}</DashboardShell>
      </LayoutRoot>
    )
  }
  return (
    <LayoutRoot>
      <DashboardShell ui={ui} session={session}>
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
