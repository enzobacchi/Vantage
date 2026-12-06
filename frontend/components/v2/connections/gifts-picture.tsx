import type { ReactNode } from "react"

import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { QB_AUTH_HREF, type PrimaryAction } from "@/components/v2/connections/shared"
import { ago, count, day, gifts } from "@/lib/connections/format"
import { pictureSummary } from "@/lib/connections/scout"
import type { Lane, Picture } from "@/lib/connections/types"

const WINDOW = "in the last 7 days"

function Box({ title, sub, dashed = false, children }: { title: string; sub?: string | null; dashed?: boolean; children?: ReactNode }) {
  return (
    <div
      className={`flex min-w-0 flex-1 flex-col gap-1 rounded-xl border bg-surface px-4 py-3 ${
        dashed ? "border-dashed border-border-strong" : "border-border"
      }`}
    >
      <p className="m-0 break-words font-semibold">{title}</p>
      {sub && <p className="m-0 break-words text-ink-2">{sub}</p>}
      {children}
    </div>
  )
}

/** Points right from 1024px (three boxes need the room beside the menu) and down below it. */
function Arrow({ dashed = false }: { dashed?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-6 shrink-0 self-center rotate-90 text-ink-2 lg:rotate-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={dashed ? "3 3" : undefined}
    >
      <path d="M3 12h17M14 6l6 6-6 6" />
    </svg>
  )
}

function Chain({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-1 lg:flex-row lg:items-stretch lg:gap-3">{children}</div>
}

function LaneView({
  lane,
  now,
  timeZone,
  canManage,
  primary,
}: {
  lane: Lane
  now: Date
  timeZone: string
  canManage: boolean
  primary: PrimaryAction
}) {
  if (lane.kind === "quickbooks") {
    const { state } = lane
    if (state.kind === "off") {
      return (
        <Chain>
          <Box title="QuickBooks · Not connected" sub="Gifts would arrive on their own." dashed>
            {canManage ? (
              <div className="pt-2">
                <a
                  href={QB_AUTH_HREF}
                  className={primary === "connect-quickbooks" ? BTN_PRIMARY : BTN_SECONDARY}
                  data-primary={primary === "connect-quickbooks" ? "true" : undefined}
                >
                  Connect QuickBooks
                </a>
              </div>
            ) : (
              <p className="m-0 text-ink-2">Ask an owner or admin to connect it.</p>
            )}
          </Box>
        </Chain>
      )
    }
    const dashed = state.kind === "reconnect"
    let sub: string
    if (state.kind === "reconnect") sub = "Needs reconnecting"
    else if (state.kind === "stale") sub = `On, not checked for ${state.days} days`
    else {
      const when = ago(lane.lastSyncedAt, now, timeZone)
      sub = when ? `On, checked ${when}` : "On"
    }
    return (
      <div className="flex flex-col gap-3">
        <Chain>
          <Box title="What your bookkeeper records" sub="Checks, cards and giving-page deposits" />
          <Arrow dashed={dashed} />
          <Box title="QuickBooks" sub={sub} dashed={dashed} />
          <Arrow dashed={dashed} />
          <Box title="Vantage" sub={lane.count === null ? null : `${gifts(lane.count)} arrived ${WINDOW}`} />
        </Chain>
        {state.kind === "reconnect" && canManage && (
          <div>
            <a
              href={QB_AUTH_HREF}
              className={primary === "reconnect-quickbooks" ? BTN_PRIMARY : BTN_SECONDARY}
              data-primary={primary === "reconnect-quickbooks" ? "true" : undefined}
            >
              Reconnect QuickBooks
            </a>
          </div>
        )}
      </div>
    )
  }
  if (lane.kind === "other") {
    return (
      <Chain>
        <Box title="Other" />
        <Arrow />
        <Box title="Vantage" sub={`${count(lane.count)} ${WINDOW}`} />
      </Chain>
    )
  }
  const title = lane.kind === "hand" ? "Entered by hand" : "From a spreadsheet"
  const sub =
    lane.count > 0
      ? `${count(lane.count)} ${WINDOW}`
      : lane.lastAddedAt
        ? `Last one on ${day(lane.lastAddedAt, now, timeZone)}`
        : null
  return (
    <Chain>
      <Box title={title} />
      <Arrow />
      <Box title="Vantage" sub={sub} />
    </Chain>
  )
}

/** "How gifts reach Vantage": plain boxes and arrows, and a hidden paragraph that says the same. */
export function GiftsPicture({
  picture,
  now,
  timeZone,
  canManage,
  primary,
}: {
  picture: Picture
  now: Date
  timeZone: string
  canManage: boolean
  primary: PrimaryAction
}) {
  return (
    <figure className="m-0 flex flex-col gap-4" data-testid="gifts-picture">
      <h2 className="m-0 text-xl leading-7 font-bold">How gifts reach Vantage</h2>
      <div className="flex flex-col gap-4">
        {picture.lanes.map((lane) => (
          <div key={lane.kind} data-testid={`connections-lane-${lane.kind}`}>
            <LaneView lane={lane} now={now} timeZone={timeZone} canManage={canManage} primary={primary} />
          </div>
        ))}
      </div>
      {picture.empty && <p className="m-0 text-ink-2">No gifts in Vantage yet.</p>}
      <p className="sr-only">{pictureSummary(picture, now, timeZone)}</p>
    </figure>
  )
}
