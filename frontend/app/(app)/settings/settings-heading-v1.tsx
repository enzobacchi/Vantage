"use client"

import { useAppShell } from "@/components/app-shell"
import { Separator } from "@/components/ui/separator"

/**
 * Renders the page. `children` comes from the server payload and must not be the direct child of a
 * DOM element (see `PageSlot` in `dashboard-shell.tsx`). Adds no DOM.
 */
function PageSlot({ children }: { children: React.ReactNode }) {
  return children
}

/** v1's "Settings" heading and padding, unchanged; v2 gets its children back as they are. */
export function SettingsHeadingV1({ children }: { children: React.ReactNode }) {
  const { ui } = useAppShell()
  if (ui === "v2") return <PageSlot>{children}</PageSlot>
  return (
    <div className="flex flex-1 flex-col">
      <header className="px-4 lg:px-6 pt-6">
        <h2 className="text-xl font-semibold">Settings</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage your account settings and set e-mail preferences.
        </p>
        <Separator className="mt-6" />
      </header>
      <div className="flex-1 px-4 lg:px-6 pt-6 pb-8">
        <PageSlot>{children}</PageSlot>
      </div>
    </div>
  )
}
