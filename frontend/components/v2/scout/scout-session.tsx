"use client"

import * as React from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport, type UIMessage } from "ai"

import {
  clearScoutConversationsV2,
  getScoutConversationV2,
  getScoutConversationsV2,
  getScoutPersonV2,
} from "@/app/actions/scout"
import { useChatOverlay } from "@/components/chat/chat-provider"
import { isFresh } from "@/lib/scout/conversations"
import type { ConversationSummary } from "@/lib/scout/service"
import { scoutViewOf, type ScoutView } from "@/lib/scout/view"

/**
 * Scout's one conversation in Experience v2, shared by the panel beside the
 * page and the quick answer in the capture window, so "Keep talking" carries
 * the same messages across. Holds the chat stream, which conversation it is,
 * when it last spoke (a chat starts fresh after thirty minutes), and what
 * Scout is told about the screen. Mounted once in the dashboard shell.
 */

export type ScoutUsage = { used: number; limit: number; remaining: number; resetsAt: string }

type Stored = { open?: boolean; id?: string; at?: number }

const STORE_KEY = "vantage.scout"

function readStored(): Stored {
  try {
    const raw = window.sessionStorage.getItem(STORE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return parsed && typeof parsed === "object" ? (parsed as Stored) : {}
  } catch {
    return {}
  }
}

function writeStored(next: Stored) {
  try {
    window.sessionStorage.setItem(STORE_KEY, JSON.stringify(next))
  } catch {
    // Private windows can refuse storage; Scout then simply starts closed after a reload.
  }
}

type ScoutSession = {
  messages: UIMessage[]
  /** A question is on its way or an answer is arriving. */
  working: boolean
  streaming: boolean
  failed: boolean
  /** The person pressed Stop on the latest answer. */
  stopped: boolean
  /** An earlier conversation is being fetched. */
  loading: boolean
  usage: ScoutUsage | null
  capHit: boolean
  /** False when nothing was sent (an answer is still arriving). */
  ask: (text: string) => boolean
  stop: () => void
  retry: () => void
  newChat: () => void
  /** The capture window is showing this conversation's latest answer in place. */
  quick: boolean
  askQuick: (text: string) => boolean
  endQuick: () => void
  earlier: ConversationSummary[] | null | "error"
  loadEarlier: () => void
  openEarlier: (id: string) => Promise<boolean>
  clearEarlier: () => Promise<boolean>
}

const ScoutSessionContext = React.createContext<ScoutSession | undefined>(undefined)

export function useScout(): ScoutSession {
  const ctx = React.useContext(ScoutSessionContext)
  if (ctx === undefined) throw new Error("useScout must be used within ScoutSessionProvider")
  return ctx
}

/** For pieces drawn in both looks: the session in v2, nothing in v1. */
export function useScoutIfMounted(): ScoutSession | undefined {
  return React.useContext(ScoutSessionContext)
}

/**
 * The screen in view, read from the address at the moment it is needed. The session wraps the
 * whole frame and must not follow the address itself: doing so made a second menu click within
 * a moment of the first get lost (`e2e/experience-v2.e2e.ts`, the menu test). The open panel,
 * a leaf, follows it with `useScoutView`.
 */
const viewNow = (): ScoutView => scoutViewOf(window.location.pathname, window.location.search.replace(/^\?/, ""))

/** The screen in view and, on a profile, the donor's name. For the open panel only. */
export function useScoutView(): { view: ScoutView; donorName: string | null } {
  const pathname = usePathname() ?? ""
  const search = useSearchParams()?.toString() ?? ""
  const view = React.useMemo(() => scoutViewOf(pathname, search), [pathname, search])
  const [donor, setDonor] = React.useState<{ id: string; name: string } | null>(null)
  // The name for "Looking at …", only for a donor in this organisation.
  const donorId = view.donorId
  React.useEffect(() => {
    if (!donorId) return
    let cancelled = false
    getScoutPersonV2(donorId)
      .then((result) => {
        if (!cancelled) setDonor(result.ok ? { id: donorId, name: result.name } : null)
      })
      .catch(() => {
        if (!cancelled) setDonor(null)
      })
    return () => {
      cancelled = true
    }
  }, [donorId])
  return { view, donorName: donorId && donor?.id === donorId ? donor.name : null }
}

export function ScoutSessionProvider({ children }: { children: React.ReactNode }) {
  const { isOpen, open, pendingMessage, clearPendingMessage } = useChatOverlay()

  const conversationId = React.useRef<string>("")
  const lastAt = React.useRef<number | null>(null)

  const [transport] = React.useState(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        body: () => ({
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          conversationId: conversationId.current,
          view: viewNow(),
        }),
      })
  )
  const { messages, sendMessage, status, setMessages, stop, regenerate, error, clearError } = useChat({ transport })
  const working = status === "submitted" || status === "streaming"

  const [loading, setLoading] = React.useState(false)
  const [restored, setRestored] = React.useState(false)
  const [quick, setQuick] = React.useState(false)
  const [stopped, setStopped] = React.useState(false)
  const [usage, setUsage] = React.useState<ScoutUsage | null>(null)
  const [earlier, setEarlier] = React.useState<ConversationSummary[] | null | "error">(null)
  const [donor, setDonor] = React.useState<{ id: string; name: string } | null>(null)

  const persist = React.useCallback(
    (openNow: boolean) => writeStored({ open: openNow, id: conversationId.current, at: lastAt.current ?? undefined }),
    []
  )

  const startFresh = React.useCallback(() => {
    conversationId.current = crypto.randomUUID()
    lastAt.current = null
    setStopped(false)
    setMessages([])
    clearError()
  }, [setMessages, clearError])

  // After a reload in the same tab: the panel comes back as it was, and a conversation
  // still inside its thirty minutes comes back with it.
  React.useEffect(() => {
    const stored = readStored()
    let cancelled = false
    // `/chat` (v1's full page) sends a v2 organisation here with `?scout=open`; shown once, then removed.
    const params = new URLSearchParams(window.location.search)
    const asked = params.get("scout") === "open"
    if (asked) {
      params.delete("scout")
      const rest = params.toString()
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`)
    }
    const finish = () => {
      if (cancelled) return
      setRestored(true)
      if (stored.open || asked) open()
    }
    if (typeof stored.id === "string" && isFresh(stored.at, Date.now())) {
      conversationId.current = stored.id
      lastAt.current = stored.at ?? null
      setLoading(true)
      getScoutConversationV2(stored.id)
        .then((found) => {
          if (cancelled) return
          if (found.ok) setMessages(found.messages as unknown as UIMessage[])
          else conversationId.current = crypto.randomUUID()
        })
        .catch(() => {
          if (!cancelled) conversationId.current = crypto.randomUUID()
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
          finish()
        })
    } else {
      conversationId.current = crypto.randomUUID()
      finish()
    }
    return () => {
      cancelled = true
    }
    // Once, when the frame mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  React.useEffect(() => {
    if (restored) persist(isOpen)
  }, [isOpen, restored, persist])

  const refreshUsage = React.useCallback(async () => {
    try {
      const r = await fetch("/api/chat/usage")
      if (r.ok) setUsage((await r.json()) as ScoutUsage)
    } catch {
      // The line under the box simply does not show.
    }
  }, [])

  // Opening Scout after a break starts a clean conversation.
  const wasOpen = React.useRef(false)
  React.useEffect(() => {
    if (isOpen && !wasOpen.current) {
      void refreshUsage()
      if (restored && !working && messages.length > 0 && !isFresh(lastAt.current, Date.now())) startFresh()
    }
    wasOpen.current = isOpen
  }, [isOpen, restored, working, messages.length, startFresh, refreshUsage])

  // An answer finished (or failed): note the time and refresh the allowance.
  const wasWorking = React.useRef(false)
  React.useEffect(() => {
    if (wasWorking.current && !working) {
      lastAt.current = Date.now()
      persist(isOpen)
      setEarlier(null)
      void refreshUsage()
    }
    wasWorking.current = working
  }, [working, isOpen, persist, refreshUsage])

  const ask = React.useCallback(
    (text: string): boolean => {
      const question = text.trim()
      // Not while an answer is arriving, and not before a chat from before the reload is back.
      if (!question || working || !restored) return false
      if (messages.length > 0 && !isFresh(lastAt.current, Date.now())) startFresh()
      clearError()
      setStopped(false)
      lastAt.current = Date.now()
      // Remembered now, so a reload while Scout answers comes back to this chat.
      persist(isOpen)
      void sendMessage({ text: question })
      return true
    },
    [working, restored, messages.length, startFresh, clearError, sendMessage, persist, isOpen]
  )

  // A question handed over from elsewhere (the capture window, the donors list, Reports).
  React.useEffect(() => {
    if (!restored || !pendingMessage || working) return
    ask(pendingMessage)
    clearPendingMessage()
  }, [restored, pendingMessage, working, ask, clearPendingMessage])

  const askQuick = React.useCallback(
    (text: string): boolean => {
      const sent = ask(text)
      if (sent) setQuick(true)
      return sent
    },
    [ask]
  )
  const endQuick = React.useCallback(() => setQuick(false), [])

  const newChat = React.useCallback(() => {
    if (working) void stop()
    startFresh()
    persist(isOpen)
  }, [working, stop, startFresh, persist, isOpen])

  const retry = React.useCallback(() => {
    clearError()
    void regenerate()
  }, [clearError, regenerate])

  const loadEarlier = React.useCallback(() => {
    getScoutConversationsV2()
      .then((result) => setEarlier(result.ok ? result.conversations : "error"))
      .catch(() => setEarlier("error"))
  }, [])

  const openEarlier = React.useCallback(
    async (id: string) => {
      if (working) await stop()
      setLoading(true)
      try {
        const found = await getScoutConversationV2(id)
        if (!found.ok) return false
        conversationId.current = found.id
        // Reopened on purpose: it carries on from now.
        lastAt.current = Date.now()
        clearError()
        setStopped(false)
        setMessages(found.messages as unknown as UIMessage[])
        persist(isOpen)
        return true
      } catch {
        return false
      } finally {
        setLoading(false)
      }
    },
    [working, stop, clearError, setMessages, persist, isOpen]
  )

  const clearEarlier = React.useCallback(async () => {
    try {
      // An answer still arriving belongs to a chat that is about to be removed.
      if (working) await stop()
      const result = await clearScoutConversationsV2()
      if (!result.ok) return false
      setEarlier([])
      startFresh()
      return true
    } catch {
      return false
    }
  }, [working, stop, startFresh])


  const value = React.useMemo<ScoutSession>(
    () => ({
      messages,
      working,
      streaming: status === "streaming",
      failed: !!error && !working,
      loading,
      usage,
      capHit: usage != null && usage.limit > 0 && usage.used >= usage.limit,
      ask,
      stopped: stopped && !working,
      stop: () => {
        setStopped(true)
        void stop()
      },
      retry,
      newChat,
      quick,
      askQuick,
      endQuick,
      earlier,
      loadEarlier,
      openEarlier,
      clearEarlier,
    }),
    [messages, working, status, error, stopped, loading, usage, ask, stop, retry, newChat, quick, askQuick, endQuick, earlier, loadEarlier, openEarlier, clearEarlier]
  )

  return <ScoutSessionContext.Provider value={value}>{children}</ScoutSessionContext.Provider>
}
