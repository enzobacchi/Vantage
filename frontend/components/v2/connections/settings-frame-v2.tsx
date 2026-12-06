import type { ReactNode } from "react"

import { Separator } from "@/components/ui/separator"

/**
 * The heading and content wrapper `app/settings/layout.tsx` draws around a settings page today,
 * reproduced so that moving it here later changes no pixels. Not used by the layout yet.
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
