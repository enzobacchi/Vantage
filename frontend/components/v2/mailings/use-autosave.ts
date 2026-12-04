"use client"

import * as React from "react"

import { saveMailingDraftV2 } from "@/app/actions/mailings"
import type { MailingContent } from "@/lib/mailings/types"

export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "failed"

const QUIET_MS = 800

/**
 * Saves a draft after a short quiet. One save is in flight at a time and the latest content always wins.
 * A failed save keeps the content and stays marked as unsaved until the next try.
 */
export function useAutosave(id: string) {
  const [status, setStatus] = React.useState<SaveStatus>("idle")
  const latest = React.useRef<MailingContent | null>(null)
  const dirty = React.useRef(false)
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const running = React.useRef<Promise<boolean> | null>(null)
  const alive = React.useRef(true)

  const set = React.useCallback((next: SaveStatus) => {
    if (alive.current) setStatus(next)
  }, [])

  const drain = React.useCallback(async (): Promise<boolean> => {
    // Wait out a save that is already in flight, then see whether anything is left.
    while (running.current) await running.current
    if (!dirty.current || latest.current === null) return true
    const pass = (async () => {
      let ok = true
      while (dirty.current && ok && latest.current !== null) {
        const snapshot = latest.current
        dirty.current = false
        set("saving")
        try {
          const result = await saveMailingDraftV2({ id, content: snapshot })
          ok = result.ok
        } catch {
          ok = false
        }
        // A failed save keeps its content to try again.
        if (!ok) dirty.current = true
      }
      set(ok ? "saved" : "failed")
      return ok
    })()
    running.current = pass
    try {
      return await pass
    } finally {
      if (running.current === pass) running.current = null
    }
  }, [id, set])

  const schedule = React.useCallback(
    (content: MailingContent) => {
      latest.current = content
      dirty.current = true
      set("pending")
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        timer.current = null
        void drain()
      }, QUIET_MS)
    },
    [drain, set]
  )

  /** Saves what is waiting now; resolves to false when it could not be saved. */
  const flush = React.useCallback((): Promise<boolean> => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    return drain()
  }, [drain])

  // Leaving the page saves what is waiting, quietly.
  React.useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (timer.current) clearTimeout(timer.current)
      if (dirty.current) void drain()
    }
  }, [drain])

  return { status, schedule, flush, unsaved: status === "pending" || status === "failed" || status === "saving" }
}
