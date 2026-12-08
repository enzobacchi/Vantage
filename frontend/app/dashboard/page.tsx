"use client"

import React, { useEffect, useState } from "react"
import dynamic from "next/dynamic"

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
// the one in use, so a v1 organisation's HTML is what it always was; `loading` gives each its
// own Suspense boundary, as for the v2 screens below. V1Preload fetches the rest for a v1
// organisation as soon as the page is up, so switching between them stays immediate.
const V1_VIEWS = {
  dashboard: () => import("@/components/views/dashboard-view").then((m) => m.DashboardView),
  "donor-crm": () => import("@/components/views/donor-crm-view").then((m) => m.DonorCRMView),
  donations: () => import("@/components/views/donations-view").then((m) => m.DonationsView),
  "donor-map": () => import("@/components/views/donor-map-view").then((m) => m.DonorMapView),
  "saved-reports": () => import("@/components/views/saved-reports-view").then((m) => m.SavedReportsView),
  settings: () => import("@/components/views/settings-view").then((m) => m.SettingsView),
  tasks: () => import("@/components/views/tasks-view").then((m) => m.TasksView),
} as const

const nothing = () => null
const DashboardView = dynamic(V1_VIEWS.dashboard, { loading: nothing })
const DonorCRMView = dynamic(V1_VIEWS["donor-crm"], { loading: nothing })
const DonationsView = dynamic(V1_VIEWS.donations, { loading: nothing })
const DonorMapView = dynamic(V1_VIEWS["donor-map"], { loading: nothing })
const SavedReportsView = dynamic(V1_VIEWS["saved-reports"], { loading: nothing })
const SettingsView = dynamic(V1_VIEWS.settings, { loading: nothing })
const TasksView = dynamic(V1_VIEWS.tasks, { loading: nothing })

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

const VIEWS = {
  dashboard: HomeView,
  "donor-crm": DonorsView,
  donations: GivingView,
  "donor-map": MapView,
  "saved-reports": ReportsView,
  settings: SettingsView,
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
