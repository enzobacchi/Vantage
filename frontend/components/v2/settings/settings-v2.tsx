"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import {
  Bell,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CreditCard,
  FileText,
  KeyRound,
  Mail,
  User,
  Users,
  type LucideIcon,
} from "lucide-react"

import { SettingsEmailTemplates } from "@/app/(app)/settings/settings-email-templates"
import { SettingsYearEndReceipts } from "@/app/(app)/settings/settings-year-end-receipts"
import { useAppShell } from "@/components/app-shell"
import { BillingSkeleton } from "@/components/v2/billing/billing-skeleton"
import { ConnectionsSkeleton } from "@/components/v2/connections/connections-skeleton"
import {
  MOVING_TO,
  roleOf,
  rowLabel,
  settingsGroups,
  settingsHref,
  settingsView,
  type SettingsRole,
  type SettingsTab,
} from "@/lib/settings-v2/nav"
import { movingLine } from "@/lib/settings-v2/words"
import { cn } from "@/lib/utils"

import { ActivityV2 } from "./activity-v2"
import { ApiKeysV2 } from "./api-keys-v2"
import { NotificationsV2 } from "./notifications-v2"
import { OrganisationV2 } from "./organisation-v2"
import { ProfileV2 } from "./profile-v2"
import { PAGE, PAGE_TITLE, PROSE } from "./shared"
import { TeamV2 } from "./team-v2"

const ConnectionsV2 = dynamic(() => import("@/components/v2/connections/connections-v2"), {
  loading: () => <ConnectionsSkeleton />,
})

const BillingV2 = dynamic(() => import("@/components/v2/billing/billing-v2"), {
  loading: () => <BillingSkeleton />,
})

const ICON: Record<SettingsTab, LucideIcon> = {
  profile: User,
  notifications: Bell,
  organization: Building2,
  team: Users,
  billing: CreditCard,
  "api-keys": KeyRound,
  "audit-log": ClipboardList,
  "email-templates": Mail,
  "year-end": FileText,
}

const V1_PAGE: Partial<Record<SettingsTab, React.ComponentType>> = {
  "email-templates": SettingsEmailTemplates,
  "year-end": SettingsYearEndReceipts,
}

/**
 * v2 Settings (`design-system/vantage/pages/settings.md` → Release 3a). `tab=integrations` is
 * Connections, a page of its own. Every other address is the side list and the page it names:
 * from 1024px side by side (no tab opens Profile); below that, no tab is the list and a tab is
 * its page with a back link. Which rows and pages a person gets is `lib/settings-v2/nav.ts`.
 */
export default function SettingsV2() {
  const { role: rawRole } = useAppShell()
  const role = roleOf(rawRole)
  const searchParams = useSearchParams()
  const view = settingsView(searchParams.get("tab"), role)
  if (view.kind === "connections") return <ConnectionsV2 />
  if (view.kind === "moved") return <Moved href={view.href} />
  return <SettingsFrame tab={view.tab} implicit={view.implicit} role={role} />
}

/** A page that now lives on Giving or Donors: go there, where its sheet opens. */
function Moved({ href }: { href: string }) {
  const router = useRouter()
  React.useEffect(() => {
    router.replace(href)
  }, [router, href])
  return <div data-testid="settings-moved" aria-busy="true" className="min-h-40" />
}

function SettingsFrame({ tab, implicit, role }: { tab: SettingsTab; implicit: boolean; role: SettingsRole }) {
  const column = React.useRef<HTMLDivElement | null>(null)
  useFocusTitleOnChange(tab, column)

  return (
    <div data-testid="settings-v2" className="mx-auto flex w-full max-w-[1208px] items-start text-ink">
      <SettingsList tab={tab} implicit={implicit} role={role} />
      <div
        ref={column}
        data-testid="settings-page"
        data-tab={tab}
        className={cn("min-w-0 flex-1", implicit && "hidden lg:block")}
      >
        {!implicit && (
          <div className="px-4 pt-4 sm:px-6 lg:hidden">
            <Link
              href="/settings"
              className="-ml-2 inline-flex h-11 cursor-pointer items-center gap-1 rounded-xl px-2 font-semibold text-indigo-text hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
            >
              <ChevronLeft aria-hidden className="size-[18px]" strokeWidth={1.75} />
              Settings
            </Link>
          </div>
        )}
        <SettingsPage tab={tab} />
      </div>
    </div>
  )
}

function SettingsPage({ tab }: { tab: SettingsTab }) {
  switch (tab) {
    case "profile":
      return <ProfileV2 />
    case "notifications":
      return <NotificationsV2 />
    case "organization":
      return <OrganisationV2 />
    case "team":
      return <TeamV2 />
    case "billing":
      return <BillingV2 />
    case "api-keys":
      return <ApiKeysV2 />
    case "audit-log":
      return <ActivityV2 />
    default:
      return <MovingPage tab={tab} />
  }
}

/** Today's page, unchanged, under one quiet line saying where it is going. */
function MovingPage({ tab }: { tab: SettingsTab }) {
  const Page = V1_PAGE[tab]
  const home = MOVING_TO[tab]
  return (
    <div className={PAGE}>
      <header className="flex flex-col gap-2">
        <h1 data-settings-title tabIndex={-1} className={PAGE_TITLE}>
          {rowLabel(tab)}
        </h1>
        {home && <p className={cn(PROSE, "text-ink-2")}>{movingLine(home)}</p>}
      </header>
      {Page && <Page />}
    </div>
  )
}

function SettingsList({ tab, implicit, role }: { tab: SettingsTab; implicit: boolean; role: SettingsRole }) {
  return (
    <nav
      aria-label="Settings"
      className={cn(
        "w-full shrink-0 px-4 py-6 sm:px-6 lg:sticky lg:top-0 lg:w-[264px] lg:py-10 lg:pr-0 lg:pl-10",
        !implicit && "hidden lg:block"
      )}
    >
      <p className="m-0 mb-4 text-xl leading-7 font-bold lg:mb-6">Settings</p>
      <div className="flex flex-col gap-6">
        {settingsGroups(role).map((group) => (
          <div key={group.id} className="flex flex-col gap-1">
            <p className="m-0 px-3 text-sm leading-5 font-semibold text-ink-2">{group.label}</p>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              {group.rows.map((row) => {
                const Icon = ICON[row.tab]
                const current = row.tab === tab
                return (
                  <li key={row.tab}>
                    <Link
                      href={settingsHref(row.tab)}
                      aria-current={current ? "page" : undefined}
                      data-settings-row={row.tab}
                      className={cn(
                        "flex h-[52px] cursor-pointer items-center gap-3 px-3 lg:rounded-xl transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none lg:h-11",
                        "border-b border-border lg:border-b-0",
                        current
                          ? cn(
                              // No tab on a phone is the list itself: nothing is open, so nothing is lit.
                              implicit ? "lg:bg-indigo-soft lg:font-semibold lg:text-indigo-text" : "bg-indigo-soft font-semibold text-indigo-text"
                            )
                          : "text-ink hover:bg-surface-2"
                      )}
                    >
                      <Icon aria-hidden className="size-[18px] shrink-0" strokeWidth={1.75} />
                      <span className="min-w-0 flex-1 truncate">{row.label}</span>
                      <ChevronRight aria-hidden className="size-[18px] shrink-0 text-ink-3 lg:hidden" strokeWidth={1.75} />
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  )
}

/**
 * Opening a page from the list moves focus to its title (not on first load, which would take the
 * focus from wherever the person came in). Billing and the moved pages draw their title a moment
 * later, so this looks for a few frames.
 */
function useFocusTitleOnChange(tab: SettingsTab, column: React.RefObject<HTMLDivElement | null>) {
  const first = React.useRef(true)
  React.useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    let frame = 0
    let tries = 0
    const look = () => {
      const root = column.current
      const title =
        root?.querySelector<HTMLElement>("[data-settings-title]") ?? root?.querySelector<HTMLElement>("h1") ?? null
      if (title) {
        if (!title.hasAttribute("tabindex")) title.setAttribute("tabindex", "-1")
        title.focus({ preventScroll: false })
        return
      }
      if (++tries < 60) frame = requestAnimationFrame(look)
    }
    frame = requestAnimationFrame(look)
    return () => cancelAnimationFrame(frame)
  }, [tab, column])
}
