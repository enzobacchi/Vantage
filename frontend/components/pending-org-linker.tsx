"use client"

import { useEffect } from "react"

/**
 * Invisible. After "Sign in with QuickBooks" by someone who was signed out, the QuickBooks
 * callback leaves a short-lived cookie naming the organisation to claim. The dashboard
 * layout renders this only when that cookie is present (it is httpOnly, so only the server
 * can see it); this then asks the server to link the organisation to the signed-in user.
 * The sign-in and sign-up forms make the same request themselves; this covers arriving on
 * the dashboard any other way.
 */
export function PendingOrgLinker() {
  useEffect(() => {
    fetch("/api/auth/link-pending-org", { method: "POST", credentials: "include" }).catch(() => {})
  }, [])
  return null
}
