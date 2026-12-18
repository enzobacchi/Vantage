"use client"

import * as React from "react"
import Link from "next/link"

import { BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import {
  BILLING_HREF,
  CONTACT_HREF,
  QB_AUTH_HREF,
} from "@/components/v2/connections/shared"
import type { UseQuickBooks } from "@/components/v2/connections/use-quickbooks"
import { Switch } from "@/components/ui/switch"
import { count } from "@/lib/connections/format"
import type { QuickBooksState, QuickBooksStatus } from "@/lib/connections/types"

interface Props {
  id: string
  qb: UseQuickBooks
  status: QuickBooksStatus
  state: QuickBooksState
  /** The reason QuickBooks gave when it could not connect (read from the address on the way back). */
  connectError: string | null
}

/** The QuickBooks Manage panel, opened in place under its row. */
export function QuickBooksManage({ id, qb, status, state, connectError }: Props) {
  const [confirming, setConfirming] = React.useState(false)
  const connected = state.kind === "on" || state.kind === "stale"
  const busy = qb.sync.kind === "running"
  const { writeback } = qb
  const confirmRef = React.useRef<HTMLDivElement>(null)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const wasConfirming = React.useRef(false)

  // Focus moves into the confirm when it opens, and back to the button when it closes.
  React.useEffect(() => {
    if (confirming) confirmRef.current?.focus()
    else if (wasConfirming.current) triggerRef.current?.focus()
    wasConfirming.current = confirming
  }, [confirming])

  return (
    <div id={id} role="group" aria-label="Manage QuickBooks" className="flex flex-col gap-4 pb-4 pt-1">
      {connectError && (
        <div role="alert" className="flex flex-col gap-1">
          <p className="m-0 text-red">QuickBooks could not connect.</p>
          <p className="m-0 break-words text-ink-2">{connectError}</p>
        </div>
      )}

      {state.kind === "reconnect" && (
        <div className="flex flex-col gap-1">
          <p className="m-0 max-w-[62ch]">
            QuickBooks stopped letting Vantage in. Reconnect to start bringing gifts in again. You will need to sign in as a
            QuickBooks company admin.
          </p>
          {state.reason && <p className="m-0 break-words text-ink-2">{state.reason}</p>}
        </div>
      )}

      {status.canManage ? (
        (state.kind === "off" || state.kind === "reconnect") && (
          <div>
            <a href={QB_AUTH_HREF} className={BTN_SECONDARY}>
              {state.kind === "reconnect" ? "Reconnect QuickBooks" : "Connect QuickBooks"}
            </a>
          </div>
        )
      ) : (
        <p className="m-0 max-w-[62ch] text-ink-2">
          {state.kind === "off" || state.kind === "reconnect"
            ? `Ask an owner or admin to ${state.kind === "reconnect" ? "reconnect" : "connect"} QuickBooks. Only they can change your organisation's QuickBooks connection.`
            : "Only an owner or admin can change your organisation's QuickBooks connection."}
        </p>
      )}

      {/* Sync messages show whatever the QuickBooks state is (the first import can fail before it is "connected"). */}
      <div aria-live="polite" className="min-w-0 empty:-mt-4">
        {busy && <p className="m-0 text-ink-2">Checking QuickBooks. This can take up to a minute.</p>}
        {qb.sync.kind === "done" && (
          <p className="m-0 text-ink-2">
            {qb.sync.result.records === null
              ? "Checked just now."
              : `Checked just now. ${count(qb.sync.result.records)} ${qb.sync.result.records === 1 ? "record" : "records"} looked at.`}
          </p>
        )}
      </div>
      {qb.sync.kind === "error" && (
        <p role="alert" className="m-0 max-w-[62ch] break-words text-red">
          {qb.sync.message}
        </p>
      )}

      {connected && (
        <>
          <div className="flex flex-col items-start gap-2">
            <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={() => void qb.runSync()}>
              Check for new gifts now
            </button>
            {qb.sync.kind === "done" && qb.sync.result.limit && (
              <p className="m-0 max-w-[62ch]">
                {count(qb.sync.result.limit.skipped)} {qb.sync.result.limit.skipped === 1 ? "donor was" : "donors were"} not brought
                in. Your plan holds {count(qb.sync.result.limit.planMax)} donors.{" "}
                {qb.sync.result.limit.planMax === 10_000 ? (
                  <a href={CONTACT_HREF} className={`${LINK_FOCUS} font-semibold text-indigo-text underline`}>
                    Contact us
                  </a>
                ) : (
                  <Link prefetch={false} href={BILLING_HREF} className={`${LINK_FOCUS} font-semibold text-indigo-text underline`}>
                    See plans
                  </Link>
                )}
              </p>
            )}
          </div>

          <div className="flex min-h-11 items-start justify-between gap-4">
            <label htmlFor="qb-writeback" className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1">
              <span className="font-semibold">Also send gifts entered in Vantage to QuickBooks</span>
              <span className="text-ink-2">
                Each one becomes a sales receipt in QuickBooks. Only gifts entered after you turn this on are sent.
              </span>
            </label>
            <Switch
              id="qb-writeback"
              checked={writeback.enabled}
              disabled={writeback.saving}
              onCheckedChange={(next) => void writeback.toggle(next)}
              className="mt-1"
            />
          </div>

          {status.canManage && qb.addressWriteback.available && (
            <div className="flex min-h-11 items-start justify-between gap-4">
              <label htmlFor="qb-address-writeback" className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1">
                <span className="font-semibold">Also send address fixes to QuickBooks</span>
                <span className="text-ink-2">
                  When someone on your team corrects an address in Vantage, that customer&rsquo;s address in QuickBooks
                  changes to match. Fixes made before you turn this on are not sent.
                </span>
              </label>
              <Switch
                id="qb-address-writeback"
                checked={qb.addressWriteback.enabled}
                disabled={qb.addressWriteback.saving}
                onCheckedChange={(next) => void qb.addressWriteback.toggle(next)}
                className="mt-1"
              />
            </div>
          )}

          <div className="flex flex-col items-start gap-2">
            {confirming ? (
              <div
                ref={confirmRef}
                tabIndex={-1}
                role="group"
                aria-label="Bring everything in again"
                className="flex flex-col items-start gap-3 outline-none"
              >
                <p className="m-0 max-w-[62ch]">
                  This re-reads every donor and gift from QuickBooks and can take a few minutes.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className={BTN_SECONDARY}
                    disabled={busy}
                    onClick={() => {
                      setConfirming(false)
                      void qb.runSync({ full: true })
                    }}
                  >
                    Bring everything in
                  </button>
                  <button type="button" className={BTN_TEXT} onClick={() => setConfirming(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button ref={triggerRef} type="button" className={BTN_TEXT} disabled={busy} onClick={() => setConfirming(true)}>
                Bring everything in again
              </button>
            )}
          </div>

          {status.realmId && <p className="m-0 break-words text-sm text-ink-2">Company ID {status.realmId}</p>}
        </>
      )}
    </div>
  )
}
