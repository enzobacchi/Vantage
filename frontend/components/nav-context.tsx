"use client"

import * as React from "react"
import { useRouter, useSearchParams, usePathname } from "next/navigation"

import {
  DASHBOARD_PATH,
  isNavView,
  navigationToDonor,
  navigationToView,
  type Navigation,
  type NavView,
} from "@/lib/app-shell"

interface NavContextType {
  activeView: NavView
  setActiveView: (view: NavView) => void
  setActiveViewOnly: (view: NavView) => void
  selectedDonorId: string | null
  openDonor: (donorId: string) => void
  clearSelectedDonor: () => void
}

const NavContext = React.createContext<NavContextType | undefined>(undefined)

export function NavProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  // Starts on the view the address names, so opening /dashboard?view=donations renders (and
  // loads) Giving alone, not Home first with Giving behind it. The server reads the same
  // address, so its HTML and the browser's first render agree.
  const [activeView, setActiveViewState] = React.useState<NavView>(() => {
    const viewParam = pathname === DASHBOARD_PATH ? searchParams.get("view") : null
    return isNavView(viewParam) ? viewParam : "dashboard"
  })

  const go = React.useCallback(
    (navigation: Navigation) => {
      if (navigation.method === "replace") {
        router.replace(navigation.href, { scroll: false })
      } else {
        router.push(navigation.href)
      }
    },
    [router]
  )

  // Works from every page: on the dashboard the view is swapped in place, from
  // anywhere else it is a navigation to that view (see lib/app-shell.ts).
  const setActiveView = React.useCallback(
    (view: NavView) => {
      // "settings" is a page of its own now, so the dashboard keeps showing what it shows.
      if (view !== "settings") setActiveViewState(view)
      go(navigationToView(view, pathname, searchParams.toString()))
    },
    [pathname, searchParams, go]
  )

  // Sync activeView from URL: /dashboard with no view param (or invalid) = dashboard; otherwise use view param.
  React.useEffect(() => {
    if (pathname !== DASHBOARD_PATH) return
    const viewParam = searchParams.get("view")
    if (isNavView(viewParam)) {
      setActiveViewState(viewParam)
    } else {
      setActiveViewState("dashboard")
    }
  }, [pathname, searchParams])

  // Updates local view state immediately without a redundant router call.
  // Use this from nav links where the Link's href already handles navigation.
  const setActiveViewOnly = React.useCallback((view: NavView) => {
    setActiveViewState(view)
  }, [])

  const [selectedDonorId, setSelectedDonorId] = React.useState<string | null>(null)

  // Opens a donor's side panel in the donor list, from every page. On the dashboard
  // the donor list takes the donor from here; from anywhere else it reads it from
  // the address, so it also survives the move from Settings (a separate shell).
  const openDonor = React.useCallback(
    (donorId: string) => {
      if (pathname === DASHBOARD_PATH) setSelectedDonorId(donorId)
      // Set before navigating, so a dashboard page arriving from elsewhere mounts the donor list first.
      setActiveViewState("donor-crm")
      go(navigationToDonor(donorId, pathname))
    },
    [pathname, go]
  )

  const clearSelectedDonor = React.useCallback(() => {
    setSelectedDonorId(null)
  }, [])

  return (
    <NavContext.Provider
      value={{
        activeView,
        setActiveView,
        setActiveViewOnly,
        selectedDonorId,
        openDonor,
        clearSelectedDonor,
      }}
    >
      {children}
    </NavContext.Provider>
  )
}

export function useNav() {
  const context = React.useContext(NavContext)
  if (context === undefined) {
    throw new Error("useNav must be used within a NavProvider")
  }
  return context
}

export type { NavView }
