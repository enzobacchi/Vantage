import type { ReactNode } from "react"

import { Separator } from "@/components/ui/separator"

/**
 * The "Settings" heading and content wrapper around a v2 settings page that has not been redone yet.
 * It is the markup the v1 branch of `app/settings/layout.tsx` draws, kept identical on purpose. The v2
 * branch of that layout draws nothing, because Connections (same address, `tab=integrations`) has no
 * Settings heading; `app/settings/page.tsx` decides which of the two to show.
 */
export function SettingsFrameV2({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="px-4 lg:px-6 pt-6">
        <h2 className="text-xl font-semibold">Settings</h2>
        <p className="mt-1 text-sm text-muted-foreground">Manage your account settings and set e-mail preferences.</p>
        <Separator className="mt-6" />
      </header>
      <div className="flex-1 px-4 lg:px-6 pt-6 pb-8">{children}</div>
    </div>
  )
}
