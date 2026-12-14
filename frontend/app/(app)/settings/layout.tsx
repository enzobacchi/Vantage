import { LayoutRoot } from "@/components/layout-root"

import { SettingsHeadingV1 } from "./settings-heading-v1"

/**
 * Settings sits inside the one frame (`app/(app)/layout.tsx`). This layout only adds v1's
 * "Settings" heading; v2's Settings draws its own list and titles (`components/v2/settings`).
 */
// Bringing in a spreadsheet runs from Settings, a batch of rows per server action. A batch
// reads the whole organisation, looks addresses up for the map and writes hundreds of rows,
// so it gets the same minute the sync and export routes have. (The page itself is a client
// component, where this setting has no effect; the layout is where it counts.)
export const maxDuration = 60

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  // A client component returned from a layout goes inside LayoutRoot (CLAUDE.md → App shell).
  return (
    <LayoutRoot>
      <SettingsHeadingV1>{children}</SettingsHeadingV1>
    </LayoutRoot>
  )
}
