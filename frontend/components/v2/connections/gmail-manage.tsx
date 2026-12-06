"use client"

import * as React from "react"

import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { BTN_TEXT_RED, GMAIL_AUTH_HREF } from "@/components/v2/connections/shared"
import type { UseGmail } from "@/components/v2/connections/use-gmail"
import type { GmailState } from "@/lib/connections/types"

interface Props {
  id: string
  gmail: UseGmail
  state: GmailState
}

/** The Gmail Manage panel, opened in place under its row. */
export function GmailManage({ id, gmail, state }: Props) {
  const [confirming, setConfirming] = React.useState(false)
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
    <div id={id} role="group" aria-label="Manage Gmail" className="flex flex-col items-start gap-3 pb-4 pt-1">
      {state.kind === "on" ? (
        confirming ? (
          <div
            ref={confirmRef}
            tabIndex={-1}
            role="group"
            aria-label="Disconnect Gmail"
            className="flex flex-col items-start gap-3 outline-none"
          >
            <p className="m-0 max-w-[62ch]">Disconnect Gmail? Emails to donors will stop sending from your address.</p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={BTN_TEXT_RED}
                disabled={gmail.disconnecting}
                onClick={() => {
                  void gmail.disconnect().then(() => setConfirming(false))
                }}
              >
                Disconnect
              </button>
              <button type="button" className={BTN_TEXT} disabled={gmail.disconnecting} onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button ref={triggerRef} type="button" className={BTN_TEXT_RED} onClick={() => setConfirming(true)}>
            Disconnect
          </button>
        )
      ) : (
        <a href={GMAIL_AUTH_HREF} className={BTN_SECONDARY}>
          {state.kind === "reconnect" ? "Reconnect Gmail" : "Connect Gmail"}
        </a>
      )}
    </div>
  )
}
