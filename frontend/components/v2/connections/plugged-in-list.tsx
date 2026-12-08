"use client"

import type { ReactNode } from "react"
import Link from "next/link"

import type { Section } from "@/app/actions/home"
import { Chip } from "@/components/v2/chip"
import { GmailManage } from "@/components/v2/connections/gmail-manage"
import { QuickBooksManage } from "@/components/v2/connections/quickbooks-manage"
import type { PanelId } from "@/components/v2/connections/shared"
import type { UseGmail } from "@/components/v2/connections/use-gmail"
import type { UseQuickBooks } from "@/components/v2/connections/use-quickbooks"
import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { groupEmailLine, quickBooksActivity } from "@/lib/connections/scout"
import { gmailState, groupEmailState, quickBooksState } from "@/lib/connections/state"
import type { Arrivals, GroupEmailFacts } from "@/lib/connections/types"

const QB_PANEL = "connections-panel-quickbooks"
const GMAIL_PANEL = "connections-panel-gmail"

interface Props {
  now: Date
  timeZone: string
  qb: UseQuickBooks
  gmail: UseGmail
  arrivals: Arrivals | null
  groupEmail: Section<GroupEmailFacts | null>
  open: PanelId | null
  onOpenChange: (panel: PanelId | null) => void
  connectError: string | null
  onRetryGroupEmail: () => void
}

function RowShell({
  name,
  children,
  testId,
}: {
  name: string
  children: ReactNode
  testId: string
}) {
  return (
    <li className="border-t border-border py-4 first:border-t-0 first:pt-0" data-testid={testId}>
      <h3 className="m-0 text-lg leading-7 font-bold">{name}</h3>
      {children}
    </li>
  )
}

function RowBody({
  sentence,
  chip,
  reason,
  activity,
  action,
}: {
  sentence: string
  chip: ReactNode
  reason?: string | null
  activity: string | null
  action: ReactNode
}) {
  return (
    <div className="mt-1 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 max-w-[62ch] flex-1 basis-72 flex-col gap-2">
        <p className="m-0">{sentence}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">{chip}</div>
        {reason && <p className="m-0 break-words text-ink-2">{reason}</p>}
        {activity && <p className="m-0 break-words text-ink-2">{activity}</p>}
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  )
}

function RowSkeleton() {
  return <div className="mt-2 h-16 w-full animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none" />
}

function ManageButton({
  label,
  name,
  panelId,
  open,
  onClick,
}: {
  label: string
  name: string
  panelId: string
  open: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={BTN_SECONDARY}
      aria-label={name}
      aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      onClick={onClick}
    >
      {label}
    </button>
  )
}

/** The ruled list of what is plugged in: QuickBooks, Gmail and Group email. */
export function PluggedInList({
  now,
  timeZone,
  qb,
  gmail,
  arrivals,
  groupEmail,
  open,
  onOpenChange,
  connectError,
  onRetryGroupEmail,
}: Props) {
  const toggle = (panel: PanelId) => onOpenChange(open === panel ? null : panel)

  return (
    <ul className="m-0 flex list-none flex-col p-0">
      <RowShell name="QuickBooks" testId="connection-quickbooks">
        {qb.status.phase === "loading" && <RowSkeleton />}
        {qb.status.phase === "error" && <SectionError onRetry={() => void qb.reloadStatus()} />}
        {qb.status.phase === "ready" &&
          (() => {
            const status = qb.status.value
            const state = quickBooksState(status, now)
            const isOpen = open === "quickbooks"
            const chip = (
              <span data-testid="connections-state-quickbooks">
                {state.kind === "on" ? (
                  <Chip variant="arrived">On</Chip>
                ) : state.kind === "stale" ? (
                  <Chip variant="neutral">{`On, but not checked for ${state.days} days`}</Chip>
                ) : state.kind === "reconnect" ? (
                  <Chip variant="neutral">Needs reconnecting</Chip>
                ) : (
                  <Chip variant="neutral">Not connected</Chip>
                )}
              </span>
            )
            return (
              <>
                <RowBody
                  sentence="Brings in every gift and donor your bookkeeper records."
                  chip={chip}
                  reason={state.kind === "reconnect" && !isOpen ? state.reason : null}
                  activity={quickBooksActivity({
                    state,
                    lastSyncedAt: status.lastSyncedAt,
                    lastGiftAt: arrivals?.bySource.quickbooks.lastAddedAt ?? null,
                    now,
                    timeZone,
                  })}
                  action={
                    <ManageButton
                      label="Manage"
                      name="Manage QuickBooks"
                      panelId={QB_PANEL}
                      open={isOpen}
                      onClick={() => toggle("quickbooks")}
                    />
                  }
                />
                {isOpen && (
                  <QuickBooksManage
                    id={QB_PANEL}
                    qb={qb}
                    status={status}
                    state={state}
                    connectError={connectError}
                  />
                )}
              </>
            )
          })()}
      </RowShell>

      <RowShell name="Gmail" testId="connection-gmail">
        {gmail.status.phase === "loading" && <RowSkeleton />}
        {gmail.status.phase === "error" && <SectionError onRetry={() => void gmail.reloadStatus()} />}
        {gmail.status.phase === "ready" &&
          (() => {
            const state = gmailState(gmail.status.value)
            const isOpen = open === "gmail"
            const chip = (
              <span data-testid="connections-state-gmail">
                {state.kind === "on" ? (
                  <Chip variant="arrived">On</Chip>
                ) : state.kind === "reconnect" ? (
                  <Chip variant="neutral">Needs reconnecting</Chip>
                ) : (
                  <Chip variant="neutral">Not connected</Chip>
                )}
              </span>
            )
            return (
              <>
                <RowBody
                  sentence="Sends email to donors as you, from your own address. Vantage cannot read, delete or search your inbox."
                  chip={chip}
                  activity={state.kind === "on" && state.email ? `Sending as ${state.email}` : null}
                  action={
                    <ManageButton
                      label="Manage"
                      name="Manage Gmail"
                      panelId={GMAIL_PANEL}
                      open={isOpen}
                      onClick={() => toggle("gmail")}
                    />
                  }
                />
                {isOpen && <GmailManage id={GMAIL_PANEL} gmail={gmail} state={state} />}
              </>
            )
          })()}
      </RowShell>

      {!groupEmail.ok && (
        <RowShell name="Group email" testId="connection-group-email">
          <SectionError onRetry={onRetryGroupEmail} />
        </RowShell>
      )}
      {groupEmail.ok && groupEmail.data !== null && (
        <RowShell name="Group email" testId="connection-group-email">
          {(() => {
            const state = groupEmailState(groupEmail.data)
            return (
              <RowBody
                sentence="Sends an email to a group of donors, with an unsubscribe link, through Vantage's mail service."
                chip={
                  <span data-testid="connections-state-group-email">
                    {state.kind === "set_up" ? (
                      <Chip variant="arrived">Set up</Chip>
                    ) : (
                      <Chip variant="neutral">Not set up</Chip>
                    )}
                  </span>
                }
                activity={groupEmailLine(state)}
                action={
                  <Link prefetch={false} href="/dashboard/mailings" className={BTN_SECONDARY}>
                    Open Mailings
                  </Link>
                }
              />
            )
          })()}
        </RowShell>
      )}
    </ul>
  )
}
