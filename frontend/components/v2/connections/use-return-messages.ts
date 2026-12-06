"use client"

import * as React from "react"
import { toast } from "sonner"

import { QB_AUTH_HREF } from "@/components/v2/connections/shared"

const RETURN_PARAMS = ["qb", "realmId", "qb_error", "gmail", "gmail_error"] as const

interface Handlers {
  /** The address says QuickBooks connected: open its panel and start the first full import. */
  onQuickBooksConnected: () => void
  /** QuickBooks could not connect: open its panel and show the reason. */
  onQuickBooksError: (reason: string) => void
  onGmailConnected: () => void
}

/**
 * The words QuickBooks and Gmail leave in the address on the way back. Read once on
 * mount (a ref guards React's double effect), shown once, then taken out of the
 * address so a reload neither repeats a message nor starts another import.
 */
export function useReturnMessages(handlers: Handlers): void {
  const done = React.useRef(false)
  const latest = React.useRef(handlers)
  React.useEffect(() => {
    latest.current = handlers
  }, [handlers])

  React.useEffect(() => {
    if (done.current) return
    done.current = true
    const url = new URL(window.location.href)
    const p = url.searchParams
    const qb = p.get("qb")
    const realmId = p.get("realmId")
    const qbError = p.get("qb_error")
    const gmail = p.get("gmail")
    const gmailError = p.get("gmail_error")
    if (!RETURN_PARAMS.some((k) => p.has(k))) return

    if (qb === "realm_conflict") {
      toast.warning("This QuickBooks company is linked to another Vantage organisation. Connecting it here stops it there.", {
        duration: 12000,
        action: {
          label: "Connect anyway",
          onClick: () => {
            window.location.href = `${QB_AUTH_HREF}?confirmRealmMove=1`
          },
        },
      })
    } else if (qb === "forbidden_role") {
      toast.error("Only an owner or admin can connect QuickBooks.", { duration: 10000 })
    } else if (qb === "realm_conflict_owner_only") {
      toast.error("Only the owner can move a QuickBooks company that is linked to another organisation.", {
        duration: 10000,
      })
    }
    if (qb === "connected" && realmId) {
      toast.success("QuickBooks connected. Bringing your gifts in now.")
      latest.current.onQuickBooksConnected()
    }
    if (qbError) latest.current.onQuickBooksError(qbError)
    if (gmail === "connected") {
      toast.success("Gmail connected.")
      latest.current.onGmailConnected()
    } else if (gmailError) {
      toast.error("Gmail could not connect.", { description: gmailError })
    }

    for (const k of RETURN_PARAMS) p.delete(k)
    const query = p.toString()
    window.history.replaceState(window.history.state, "", `${url.pathname}${query ? `?${query}` : ""}${url.hash}`)
  }, [])
}
