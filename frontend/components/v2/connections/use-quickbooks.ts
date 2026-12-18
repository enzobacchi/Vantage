"use client"

import * as React from "react"
import { toast } from "sonner"

import {
  getQBAddressWritebackEnabled,
  getQBWritebackEnabled,
  setQBAddressWritebackEnabled,
  setQBWritebackEnabled,
} from "@/app/actions/settings"
import type { Loadable } from "@/components/v2/connections/shared"
import { parseQuickBooksStatus } from "@/lib/connections/state"
import type { QuickBooksStatus } from "@/lib/connections/types"

/** What the last check or import said, in the words the page shows. */
export interface SyncDone {
  /** Records the server reports having looked at; null when it did not say. */
  records: number | null
  /** Set when the plan's donor limit stopped the import. */
  limit: { skipped: number; planMax: number } | null
}

export type SyncState =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "done"; result: SyncDone }
  | { kind: "error"; message: string }

interface SyncResponse {
  usedRealmId?: string
  realmId?: string
  recordsProcessed?: number
  donorsSkippedLimit?: number
  capReached?: boolean
  planMaxDonors?: number
}

export interface UseQuickBooks {
  status: Loadable<QuickBooksStatus>
  reloadStatus: () => Promise<void>
  sync: SyncState
  /** Forgets a finished result or error (not a running check), e.g. when the panel closes. */
  clearSync: () => void
  /** Same requests as the v1 screen: `GET /api/sync`, plus `full=true` for a full import. */
  runSync: (opts?: { full?: boolean; postConnect?: boolean }) => Promise<void>
  writeback: { enabled: boolean; saving: boolean; toggle: (enabled: boolean) => Promise<void> }
  /** Address fixes go to QuickBooks. `available` is false until the switch is set up (migration). */
  addressWriteback: { available: boolean; enabled: boolean; saving: boolean; toggle: (enabled: boolean) => Promise<void> }
}

/**
 * QuickBooks status, checks and imports, and the write-back switch. Mirrors
 * `app/settings/settings-integrations.tsx` (fetchStatus, runSync, handleWritebackToggle).
 * `onAfterSync` is called once a check or import has finished, so the page can re-read.
 */
export function useQuickBooks(onAfterSync: () => void): UseQuickBooks {
  const [status, setStatus] = React.useState<Loadable<QuickBooksStatus>>({ phase: "loading" })
  const [sync, setSync] = React.useState<SyncState>({ kind: "idle" })
  const [writebackEnabled, setWritebackEnabled] = React.useState(false)
  const [writebackSaving, setWritebackSaving] = React.useState(false)
  const [addressWriteback, setAddressWriteback] = React.useState<boolean | null>(null)
  const [addressSaving, setAddressSaving] = React.useState(false)

  const realmIdRef = React.useRef<string | null>(null)
  const afterSyncRef = React.useRef(onAfterSync)
  React.useEffect(() => {
    afterSyncRef.current = onAfterSync
  }, [onAfterSync])

  const apply = React.useCallback((next: QuickBooksStatus) => {
    realmIdRef.current = next.realmId
    setStatus({ phase: "ready", value: next })
  }, [])

  const reloadStatus = React.useCallback(async () => {
    try {
      const res = await fetch("/api/quickbooks/status")
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const next = parseQuickBooksStatus(await res.json())
      apply(next)
      if (next.connected) {
        getQBWritebackEnabled().then(setWritebackEnabled).catch(() => {})
        getQBAddressWritebackEnabled().then(setAddressWriteback).catch(() => {})
      }
    } catch {
      // Keep the last good status on screen; only a first load turns into an error.
      setStatus((prev) => (prev.phase === "ready" ? prev : { phase: "error" }))
    }
  }, [apply])

  const clearSync = React.useCallback(() => {
    setSync((prev) => (prev.kind === "running" ? prev : { kind: "idle" }))
  }, [])

  React.useEffect(() => {
    void Promise.resolve().then(reloadStatus)
  }, [reloadStatus])

  const runSync = React.useCallback(
    async (opts?: { full?: boolean; postConnect?: boolean }) => {
      try {
        setSync({ kind: "running" })
        const params = new URLSearchParams()
        if (realmIdRef.current) params.set("realmId", realmIdRef.current)
        if (opts?.full) params.set("full", "true")
        const url = `/api/sync${params.toString() ? `?${params.toString()}` : ""}`
        const res = await fetch(url)
        const text = await res.text()
        let data: unknown = null
        try {
          data = text ? JSON.parse(text) : null
        } catch {
          data = text
        }

        if (!res.ok) {
          const msg =
            typeof data === "object" && data && "error" in data
              ? String((data as { error?: string }).error)
              : `Sync failed (HTTP ${res.status}).`
          if (opts?.postConnect) {
            // Right after OAuth the connection is healthy: say the import did not finish, not that connecting failed.
            setSync({
              kind: "error",
              message: `QuickBooks is connected, but the first import did not finish: ${msg} Press Check for new gifts now to try again.`,
            })
            toast.error("Import failed", { description: msg })
          } else {
            setSync({ kind: "error", message: msg })
          }
          if (res.status === 401 || /reconnect|connect quickbooks first|no connected quickbooks organization/i.test(String(msg))) {
            await reloadStatus()
          }
          return
        }

        const d = (typeof data === "object" && data ? data : {}) as SyncResponse
        const usedRealmId = d.usedRealmId ?? d.realmId
        if (usedRealmId) {
          realmIdRef.current = usedRealmId
          setStatus((prev) =>
            prev.phase === "ready" ? { phase: "ready", value: { ...prev.value, connected: true, realmId: usedRealmId } } : prev
          )
        }
        setSync({
          kind: "done",
          result: {
            records: typeof d.recordsProcessed === "number" ? d.recordsProcessed : null,
            limit:
              d.capReached && (d.donorsSkippedLimit ?? 0) > 0
                ? { skipped: d.donorsSkippedLimit ?? 0, planMax: d.planMaxDonors ?? 0 }
                : null,
          },
        })
        await reloadStatus()
        afterSyncRef.current()
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Sync failed."
        setSync({ kind: "error", message: msg })
        toast.error("Sync failed", { description: msg })
      }
    },
    [reloadStatus]
  )

  const toggle = React.useCallback(
    async (enabled: boolean) => {
      setWritebackSaving(true)
      const previous = writebackEnabled
      setWritebackEnabled(enabled)
      try {
        await setQBWritebackEnabled(enabled)
      } catch (e) {
        setWritebackEnabled(previous)
        toast.error(e instanceof Error ? e.message : "Failed to update setting")
      } finally {
        setWritebackSaving(false)
      }
    },
    [writebackEnabled]
  )

  const toggleAddress = React.useCallback(
    async (enabled: boolean) => {
      setAddressSaving(true)
      const previous = addressWriteback
      setAddressWriteback(enabled)
      try {
        await setQBAddressWritebackEnabled(enabled)
      } catch (e) {
        setAddressWriteback(previous)
        toast.error(e instanceof Error ? e.message : "Failed to update setting")
      } finally {
        setAddressSaving(false)
      }
    },
    [addressWriteback]
  )

  return {
    status,
    reloadStatus,
    sync,
    clearSync,
    runSync,
    writeback: { enabled: writebackEnabled, saving: writebackSaving, toggle },
    addressWriteback: {
      available: addressWriteback !== null,
      enabled: addressWriteback === true,
      saving: addressSaving,
      toggle: toggleAddress,
    },
  }
}
