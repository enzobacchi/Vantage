import { LayoutRoot } from "@/components/layout-root"

import { SettingsHeadingV1 } from "./settings-heading-v1"

/**
 * Settings sits inside the one frame (`app/(app)/layout.tsx`). This layout only adds v1's
 * "Settings" heading; v2's Settings draws its own list and titles (`components/v2/settings`).
 */
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  // A client component returned from a layout goes inside LayoutRoot (CLAUDE.md → App shell).
  return (
    <LayoutRoot>
      <SettingsHeadingV1>{children}</SettingsHeadingV1>
    </LayoutRoot>
  )
}
