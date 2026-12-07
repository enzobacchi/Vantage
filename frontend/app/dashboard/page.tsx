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
import { SettingsView } from "@/components/views/settings-view"
import { DashboardView } from "@/components/views/dashboard-view"
import { DonationsView } from "@/components/views/donations-view"
import { DonorCRMView } from "@/components/views/donor-crm-view"
import { DonorMapView } from "@/components/views/donor-map-view"
import { SavedReportsView } from "@/components/views/saved-reports-view"
import { TasksView } from "@/components/views/tasks-view"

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
  // If user signed in after "Sign in with QuickBooks", link the pending org once
  useEffect(() => {
    fetch("/api/auth/link-pending-org", { method: "POST", credentials: "include" }).catch(() => {})
  }, [])

  return <MainContent />
}
