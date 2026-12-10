"use client"

import React, { useEffect, useState } from "react"
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"

import { useAppShell } from "@/components/app-shell"
import { useNav } from "@/components/nav-context"
import { DonorMapSkeleton } from "@/components/v2/donor-map/donor-map-skeleton"
import { DonorsSkeleton } from "@/components/v2/donors/donors-skeleton"
import { GivingSkeleton } from "@/components/v2/giving/giving-skeleton"
import { HomeSkeleton } from "@/components/v2/home/home-skeleton"
import { ReportsSkeleton } from "@/components/v2/reports-v2/reports-skeleton"
import { TasksSkeleton } from "@/components/v2/tasks/tasks-skeleton"

// The v1 screens, each loaded on demand, so a v2 organisation never downloads them (they
// bring the chart, PDF, drag-and-drop and map libraries with them). The server still renders
// the one in use, so a v1 organisation's HTML is what it always was; each has its own
// Suspense boundary (`lazyView`). V1Preload fetches the rest for a v1
// organisation as soon as the page is up, so switching between them stays immediate.
const V1_VIEWS = {
  dashboard: () => import("@/components/views/dashboard-view").then((m) => m.DashboardView),
  "donor-crm": () => import("@/components/views/donor-crm-view").then((m) => m.DonorCRMView),
  donations: () => import("@/components/views/donations-view").then((m) => m.DonationsView),
  "donor-map": () => import("@/components/views/donor-map-view").then((m) => m.DonorMapView),
  "saved-reports": () => import("@/components/views/saved-reports-view").then((m) => m.SavedReportsView),
  tasks: () => import("@/components/views/tasks-view").then((m) => m.TasksView),
} as const

/**
 * A v1 screen loaded on demand: `React.lazy` as the only child of its own Suspense boundary.
 * Not `next/dynamic`, which renders the lazy screen as the second of two children (after its
 * preload tag). When the screen's code is not ready the moment hydration reaches it, the React
 * bundled with Next 16.0 re-runs it and forgets that place, so every generated id below it
 * (Radix popovers, selects) differs from the server's. As an only child it has no place to forget.
 * The cost: the browser is not told to fetch the screen's code while the HTML arrives.
 * Check: `HYDRATION=1 npx playwright test e2e/hydration-ids` (v1 frame).
 */
function lazyView(load: () => Promise<React.ComponentType>): React.ComponentType {
  const Lazy = React.lazy(() => load().then((View) => ({ default: View })))
  function LazyView() {
    return (
      <React.Suspense fallback={null}>
        <Lazy />
      </React.Suspense>
    )
  }
  return LazyView
}

const DashboardView = lazyView(V1_VIEWS.dashboard)
const DonorCRMView = lazyView(V1_VIEWS["donor-crm"])
const DonationsView = lazyView(V1_VIEWS.donations)
const DonorMapView = lazyView(V1_VIEWS["donor-map"])
const SavedReportsView = lazyView(V1_VIEWS["saved-reports"])
const TasksView = lazyView(V1_VIEWS.tasks)

/** For a v1 organisation: fetch every v1 screen's code once the page is up. Renders nothing. */
function V1Preload() {
  const { ui } = useAppShell()
  useEffect(() => {
    if (ui !== "v1") return
    for (const load of Object.values(V1_VIEWS)) void load().catch(() => {})
  }, [ui])
  return null
}

// Experience v2 Home, loaded on demand so v1 organisations download only its small skeleton.
// `loading` gives it its own Suspense boundary: if its code arrives after the page starts
// hydrating, only Home waits, showing the same skeleton the server sent.
const HomeV2 = dynamic(() => import("@/components/v2/home/home-v2").then((m) => m.HomeV2), {
  loading: () => <HomeSkeleton />,
})

/** Home: the v2 screen when the organisation's frame is v2, otherwise today's dashboard. */
function HomeView() {
  const { ui } = useAppShell()
  return ui === "v2" ? <HomeV2 /> : <DashboardView />
}

// The Experience v2 donors list, loaded on demand in the same way.
const DonorsListV2 = dynamic(
  () => import("@/components/v2/donors/donors-list-v2").then((m) => m.DonorsListV2),
  { loading: () => <DonorsSkeleton /> }
)

/** Donors: the v2 list when the organisation's frame is v2, otherwise today's list. */
function DonorsView() {
  const { ui } = useAppShell()
  return ui === "v2" ? <DonorsListV2 /> : <DonorCRMView />
}

// The Experience v2 Giving screen, loaded on demand in the same way.
const GivingV2 = dynamic(
  () => import("@/components/v2/giving/giving-v2").then((m) => m.GivingV2),
  { loading: () => <GivingSkeleton /> }
)

/** Giving: the v2 screen when the organisation's frame is v2, otherwise today's donations view. */
function GivingView() {
  const { ui } = useAppShell()
  return ui === "v2" ? <GivingV2 /> : <DonationsView />
}

// The Experience v2 map, loaded on demand in the same way.
const DonorMapV2 = dynamic(
  () => import("@/components/v2/donor-map/donor-map-v2").then((m) => m.DonorMapV2),
  { loading: () => <DonorMapSkeleton /> }
)

/** Map: the v2 map when the organisation's frame is v2, otherwise today's map. */
function MapView() {
  const { ui } = useAppShell()
  return ui === "v2" ? <DonorMapV2 /> : <DonorMapView />
}

// The Experience v2 Reports screen, loaded on demand in the same way.
const ReportsV2 = dynamic(
  () => import("@/components/v2/reports-v2/reports-v2").then((m) => m.ReportsV2),
  { loading: () => <ReportsSkeleton /> }
)

/** Reports: the v2 screen when the organisation's frame is v2, otherwise today's saved reports. */
function ReportsView() {
  const { ui } = useAppShell()
  return ui === "v2" ? <ReportsV2 /> : <SavedReportsView />
}

// The Experience v2 Tasks screen, loaded on demand in the same way.
const TasksV2 = dynamic(() => import("@/components/v2/tasks/tasks-v2").then((m) => m.TasksV2), {
  loading: () => <TasksSkeleton />,
})

/** Tasks: the v2 screen when the organisation's frame is v2, otherwise today's tasks view. */
function TasksPage() {
  const { ui } = useAppShell()
  return ui === "v2" ? <TasksV2 /> : <TasksView />
}

/** The old settings screen at `/dashboard?view=settings` is gone: that address goes to Settings. */
function ToSettings() {
  const router = useRouter()
  useEffect(() => {
    router.replace("/settings")
  }, [router])
  return null
}

const VIEWS = {
  dashboard: HomeView,
  "donor-crm": DonorsView,
  donations: GivingView,
  "donor-map": MapView,
  "saved-reports": ReportsView,
  settings: ToSettings,
  tasks: TasksPage,
} as const

type ViewKey = keyof typeof VIEWS

function MainContent() {
  const { activeView } = useNav()
  const [mounted, setMounted] = useState<Set<ViewKey>>(() => new Set([activeView as ViewKey]))

  useEffect(() => {
    setMounted((prev) => {
      if (prev.has(activeView as ViewKey)) return prev
      return new Set(prev).add(activeView as ViewKey)
    })
  }, [activeView])

  return (
    <>
      <V1Preload />
      {(Object.entries(VIEWS) as [ViewKey, React.ComponentType][]).map(([key, View]) =>
        mounted.has(key) ? (
          <div key={key} style={{ display: activeView === key ? undefined : "none" }}>
            <View />
          </div>
        ) : null
      )}
    </>
  )
}

export default function Page() {
  return <MainContent />
}
