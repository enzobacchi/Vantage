/**
 * Pure rules for the frame around every screen (sidebar, header, search box):
 * where each screen lives and how to get to it from wherever the user is.
 * The React side is `components/app-shell.tsx` and `components/nav-context.tsx`.
 */

/** Which look the signed-in app wears: v1 is the shipped interface, v2 the new one (switch `experience_v2`). */
export type ShellUi = "v1" | "v2"

/** Screens shown inside `/dashboard`, chosen by its `view` parameter. */
export const NAV_VIEWS = ["dashboard", "donor-crm", "donor-map", "donations", "saved-reports", "settings", "tasks"] as const
export type NavView = (typeof NAV_VIEWS)[number]

export function isNavView(value: string | null): value is NavView {
  return value != null && (NAV_VIEWS as readonly string[]).includes(value)
}

export const DASHBOARD_PATH = "/dashboard"
export const SETTINGS_PATH = "/settings"
export const NOTIFICATION_SETTINGS_PATH = "/settings?tab=notifications"
export const PROFILE_SETTINGS_PATH = "/settings?tab=profile"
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

/**
 * The Experience v2 menu. Pure data: the icons live in `components/v2/app-sidebar-v2.tsx`.
 * An item opens a dashboard `view` (through the nav context) or goes to an `href`.
 * Screens that do not exist yet (Grants, Mailings) are deliberately absent.
 */
export type V2MenuItem = {
  id: string
  label: string
  view?: NavView
  href?: string
  children?: readonly V2MenuItem[]
}

export const V2_MENU: { main: readonly (readonly V2MenuItem[])[]; setup: readonly V2MenuItem[] } = {
  main: [
    [{ id: "home", label: "Home", view: "dashboard" }],
    [
      {
        id: "donors",
        label: "Donors",
        view: "donor-crm",
        children: [{ id: "tasks", label: "Tasks", view: "tasks" }],
      },
      { id: "major-gifts", label: "Major gifts", href: "/dashboard/pipeline" },
    ],
    [
      {
        id: "giving",
        label: "Giving",
        view: "donations",
        children: [{ id: "grants", label: "Grants", href: "/dashboard/grants" }],
      },
      { id: "campaigns", label: "Campaigns", href: "/dashboard/campaigns" },
    ],
    [
      { id: "mailings", label: "Mailings", href: "/dashboard/mailings" },
      { id: "reports", label: "Reports", view: "saved-reports" },
    ],
  ],
  setup: [
    { id: "connections", label: "Connections", href: "/settings?tab=integrations" },
    { id: "settings", label: "Settings", href: SETTINGS_PATH },
  ],
}

const V2_VIEW_ITEM: Record<NavView, string | null> = {
  dashboard: "home",
  "donor-crm": "donors",
  "donor-map": "donors", // the map is the Donors screen's other view (its List / Map switch)
  tasks: "tasks",
  donations: "giving",
  "saved-reports": "reports",
  settings: null,
}

/** Which one v2 menu item is current at this address (a current child does not also mark its parent). */
export function v2ActiveItem(pathname: string, search: string): string | null {
  const params = new URLSearchParams(search)
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`)
  if (pathname === DASHBOARD_PATH) {
    const view = params.get("view")
    if (view === null) return "home"
    return isNavView(view) ? V2_VIEW_ITEM[view] : null
  }
  if (under("/dashboard/pipeline")) return "major-gifts"
  if (under("/dashboard/campaigns")) return "campaigns"
  if (under("/dashboard/grants")) return "grants"
  if (under("/dashboard/mailings")) return "mailings"
  // The old entry page: v2 sends it on to Giving, so Giving is lit while it does.
  if (under("/dashboard/donations/entry")) return "giving"
  if (under("/dashboard/donors") || under("/donors")) return "donors"
  if (under(SETTINGS_PATH)) return params.get("tab") === "integrations" ? "connections" : "settings"
  return null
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
