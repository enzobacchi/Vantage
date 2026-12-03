import { Fragment, type ReactNode } from "react"

/**
 * What a server layout returns around its client component:
 * `<LayoutRoot><DashboardShell>…</DashboardShell></LayoutRoot>`. Adds no HTML.
 *
 * Next.js puts whatever a layout returns in a list beside nodes of its own. When that
 * is a client component whose code reaches the browser a moment after React has started,
 * the React bundled with Next 16.0 re-runs it and forgets its place in that list. Every
 * generated id below it (Radix menus, dialogs, collapsibles) then differs from the
 * server's: "A tree hydrated but some attributes of the server rendered HTML didn't
 * match the client properties". Here the place in the list is held by a fragment, which
 * never waits for code, and the client component is its only child.
 *
 * The `key` is what keeps the fragment: the server drops a fragment that has none. Keep
 * this file a server component (no "use client").
 * Check: `HYDRATION=1 npx playwright test e2e/hydration-ids`.
 */
export function LayoutRoot({ children }: { children: ReactNode }) {
  return <Fragment key="layout-root">{children}</Fragment>
}
