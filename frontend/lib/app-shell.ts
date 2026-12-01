/**
 * Pure rules for the frame around every screen (sidebar, header, search box):
 * where each screen lives and how to get to it from wherever the user is.
 * The React side is `components/app-shell.tsx` and `components/nav-context.tsx`.
 */

/** Screens shown inside `/dashboard`, chosen by its `view` parameter. */
export const NAV_VIEWS = ["dashboard", "donor-crm", "donor-map", "donations", "saved-reports", "settings", "tasks"] as const
export type NavView = (typeof NAV_VIEWS)[number]

export function isNavView(value: string | null): value is NavView {
  return value != null && (NAV_VIEWS as readonly string[]).includes(value)
}

export const DASHBOARD_PATH = "/dashboard"
export const SETTINGS_PATH = "/settings"
export const NOTIFICATION_SETTINGS_PATH = "/settings?tab=notifications"
export const LOGIN_PATH = "/login"

/**
 * The address of a screen. "settings" is the settings page: the older settings
 * screen inside the dashboard (`/dashboard?view=settings`) still opens from its
 * own address, but nothing navigates to it.
 */
export function viewHref(view: NavView): string {
  if (view === "dashboard") return DASHBOARD_PATH
  if (view === "settings") return SETTINGS_PATH
  return `${DASHBOARD_PATH}?view=${view}`
}

/** A step for the router: `replace` swaps the dashboard's view in place, `push` goes to another page. */
export type Navigation = { method: "push" | "replace"; href: string }

/**
 * How to show `view` from the current address. On `/dashboard` the view is
 * swapped in place and the other parameters are kept; from every other page
 * (a donor's profile, Pipeline, Settings…) it is an ordinary navigation.
 */
export function navigationToView(view: NavView, pathname: string, search: string): Navigation {
  if (view === "settings" || pathname !== DASHBOARD_PATH) return { method: "push", href: viewHref(view) }
  if (view === "dashboard") return { method: "replace", href: DASHBOARD_PATH }
  const params = new URLSearchParams(search)
  params.set("view", view)
  return { method: "replace", href: `${DASHBOARD_PATH}?${params.toString()}` }
}

/**
 * How to open a donor's side panel in the donor list. On `/dashboard` the
 * donor is handed over in memory (NavProvider); from another page it travels
 * in the address as `donorId`, which the donor list opens and then removes.
 */
export function navigationToDonor(donorId: string, pathname: string): Navigation {
  const list = viewHref("donor-crm")
  if (pathname === DASHBOARD_PATH) return { method: "replace", href: list }
  return { method: "push", href: `${list}&donorId=${encodeURIComponent(donorId)}` }
}

/** Two letters for the avatar: first and last name, else the name, else the email. */
export function getInitials(name: string, email: string): string {
  const trimmed = name.trim()
  if (!trimmed) return email ? email.slice(0, 2).toUpperCase() : "?"
  const parts = trimmed.split(/\s+/).filter(Boolean)
  return parts.length >= 2
    ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    : trimmed.slice(0, 2).toUpperCase()
}
