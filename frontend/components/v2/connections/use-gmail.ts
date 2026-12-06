"use client"

import * as React from "react"
import { toast } from "sonner"

import type { Loadable } from "@/components/v2/connections/shared"
import { parseGmailStatus } from "@/lib/connections/state"
import type { GmailStatus } from "@/lib/connections/types"

export interface UseGmail {
  status: Loadable<GmailStatus>
  reloadStatus: () => Promise<void>
  disconnecting: boolean
  /** `POST /api/gmail/disconnect`, then re-reads. Returns true when it worked. */
  disconnect: () => Promise<boolean>
}

/** Gmail status and Disconnect, as `app/settings/settings-integrations.tsx` does (fetchGmailStatus, handleGmailDisconnect). */
export function useGmail(onAfterDisconnect: () => void): UseGmail {
  const [status, setStatus] = React.useState<Loadable<GmailStatus>>({ phase: "loading" })
  const [disconnecting, setDisconnecting] = React.useState(false)

  const afterRef = React.useRef(onAfterDisconnect)
  React.useEffect(() => {
    afterRef.current = onAfterDisconnect
  }, [onAfterDisconnect])

  const reloadStatus = React.useCallback(async () => {
    try {
      const res = await fetch("/api/gmail/status")
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      setStatus({ phase: "ready", value: parseGmailStatus(await res.json()) })
    } catch {
      setStatus((prev) => (prev.phase === "ready" ? prev : { phase: "error" }))
    }
  }, [])

  React.useEffect(() => {
    void Promise.resolve().then(reloadStatus)
  }, [reloadStatus])

  const disconnect = React.useCallback(async () => {
    setDisconnecting(true)
    try {
      const res = await fetch("/api/gmail/disconnect", { method: "POST" })
      if (!res.ok) {
        const text = await res.text()
        toast.error("Failed to disconnect Gmail", { description: text })
        return false
      }
      toast.success("Gmail disconnected")
      await reloadStatus()
      afterRef.current()
      return true
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Disconnect failed"
      toast.error("Failed to disconnect Gmail", { description: msg })
      return false
    } finally {
      setDisconnecting(false)
    }
  }, [reloadStatus])

  return { status, reloadStatus, disconnecting, disconnect }
}
