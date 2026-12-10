"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { ArrowUp, ChevronDown, Square, X } from "lucide-react"
import { toast } from "sonner"

import { useChatOverlay } from "@/components/chat/chat-provider"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ScoutDot } from "@/components/v2/scout-dot"
import { ScoutMessage, ScoutThinking, TEXT_BUTTON } from "@/components/v2/scout/scout-messages"
import { useScout, useScoutView } from "@/components/v2/scout/scout-session"
import { whenLabel } from "@/lib/scout/conversations"
import { hasWords, workingWords, type Part } from "@/lib/scout/parts"
import { emptyLine, suggestionsFor, viewLine } from "@/lib/scout/view"
import { cn } from "@/lib/utils"

const ICON_BUTTON =
  "inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"

/** The last few conversations, newest first. Fetched each time the menu opens. */
function EarlierMenu() {
  const scout = useScout()
  const [open, setOpen] = React.useState(false)
  const [confirming, setConfirming] = React.useState(false)
  const timeZone = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, [])
  const list = scout.earlier

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setConfirming(false)
        if (next) scout.loadEarlier()
      }}
    >
      <DropdownMenuTrigger asChild>
        <button type="button" data-testid="scout-earlier" className={TEXT_BUTTON}>
          Earlier
          <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label="Earlier chats" className="w-[min(344px,calc(100vw-32px))] rounded-2xl p-2">
        {list === null ? (
          <div aria-busy="true" className="flex flex-col gap-2 p-3">
            <span className="sr-only">Loading earlier chats</span>
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-4 rounded bg-surface-2 motion-safe:animate-pulse" />
            ))}
          </div>
        ) : list === "error" ? (
          <p className="m-0 p-3 text-sm text-ink-2">Couldn&rsquo;t load earlier chats.</p>
        ) : list.length === 0 ? (
          <p className="m-0 p-3 text-sm text-ink-2">Nothing earlier yet.</p>
        ) : (
          <>
            {list.map((c) => (
              <DropdownMenuItem
                key={c.id}
                data-testid="scout-earlier-item"
                className="flex min-h-14 cursor-pointer flex-col items-start gap-0 rounded-xl px-3 py-2"
                onSelect={() => {
                  void scout.openEarlier(c.id).then((ok) => {
                    if (!ok) toast.error("Couldn't open that chat.")
                  })
                }}
              >
                <span className="max-w-full truncate text-base font-semibold text-ink">{c.title}</span>
                <span className="text-sm leading-5 text-ink-2">{whenLabel(c.updatedAt, new Date(), timeZone)}</span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            {confirming ? (
              <DropdownMenuItem
                data-testid="scout-earlier-clear-confirm"
                className="min-h-11 cursor-pointer rounded-xl px-3 text-sm font-semibold text-red"
                onSelect={() => {
                  void scout.clearEarlier().then((ok) => {
                    if (ok) toast.success("Earlier chats cleared.")
                    else toast.error("Couldn't clear earlier chats.")
                  })
                }}
              >
                Remove them all for good
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                data-testid="scout-earlier-clear"
                className="min-h-11 cursor-pointer rounded-xl px-3 text-sm font-semibold text-ink-2"
                onSelect={(event) => {
                  event.preventDefault()
                  setConfirming(true)
                }}
              >
                Clear earlier chats
              </DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The box you type in. Enter sends, Shift+Enter makes a new line; it grows to five lines. */
function Composer({ boxRef }: { boxRef: React.RefObject<HTMLTextAreaElement | null> }) {
  const scout = useScout()
  const [text, setText] = React.useState("")
  const [online, setOnline] = React.useState(true)

  React.useEffect(() => {
    const sync = () => setOnline(navigator.onLine)
    sync()
    window.addEventListener("online", sync)
    window.addEventListener("offline", sync)
    return () => {
      window.removeEventListener("online", sync)
      window.removeEventListener("offline", sync)
    }
  }, [])

  React.useEffect(() => {
    const el = boxRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  }, [text, boxRef])

  const off = scout.capHit || !online || scout.loading
  const send = () => {
    if (!text.trim() || scout.working || off) return
    scout.ask(text)
    setText("")
  }
  const usage = scout.usage
  const nearLimit = usage != null && usage.limit > 0 && usage.used >= usage.limit * 0.8 && !scout.capHit

  return (
    <div className="shrink-0 border-t border-border px-5 pt-3 pb-[max(20px,env(safe-area-inset-bottom))]">
      <div className="flex min-h-[52px] items-end gap-2 rounded-2xl border-[1.5px] border-border-strong bg-background py-1 pr-1 pl-4 transition-colors duration-150 focus-within:border-indigo motion-reduce:transition-none">
        <label htmlFor="scout-box" className="sr-only">
          Ask Scout anything
        </label>
        <textarea
          id="scout-box"
          ref={boxRef}
          rows={1}
          value={text}
          disabled={off}
          placeholder="Ask Scout anything"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            send()
          }}
          className="min-w-0 flex-1 resize-none border-0 bg-transparent py-[9px] text-base leading-6 text-ink outline-none placeholder:text-ink-3 disabled:cursor-not-allowed"
        />
        {scout.working ? (
          <button
            type="button"
            aria-label="Stop"
            data-testid="scout-stop"
            onClick={scout.stop}
            className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-indigo-soft text-indigo-text transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"
          >
            <Square size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            aria-label="Send"
            data-testid="scout-send"
            disabled={!text.trim() || off}
            onClick={send}
            className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-indigo-soft text-indigo-text transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-ink-3 motion-reduce:transition-none"
          >
            <ArrowUp size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>
      {!online ? (
        <p className="m-0 mt-2 text-sm leading-5 text-ink-2">You&rsquo;re offline. I&rsquo;ll be here when you&rsquo;re back.</p>
      ) : scout.capHit ? (
        <p data-testid="scout-limit" className="m-0 mt-2 text-sm leading-5 text-ink-2">
          You&rsquo;ve used this month&rsquo;s questions.{" "}
          <a href="/settings?tab=billing" className="font-semibold text-indigo-text underline underline-offset-[3px]">
            See plans
          </a>
        </p>
      ) : nearLimit && usage ? (
        <p className="m-0 mt-2 text-sm leading-5 text-ink-2">
          {usage.remaining} of {usage.limit} questions left this month
        </p>
      ) : null}
    </div>
  )
}

/**
 * Scout beside the page (`design-system/vantage/pages/scout.md`). A region,
 * not a dialog: from 1280px it is a column that narrows the page, below that
 * it lies over the page's right edge, and under 768px it fills the screen.
 * The page behind stays usable and a click on it never closes Scout.
 */
export function ScoutPanel() {
  const { isOpen } = useChatOverlay()
  // Closed, nothing of the panel is mounted, so nothing of it follows the address.
  return isOpen ? <OpenPanel /> : null
}

function OpenPanel() {
  const { isOpen, close } = useChatOverlay()
  const scout = useScout()
  const { view, donorName } = useScoutView()
  const router = useRouter()
  const boxRef = React.useRef<HTMLTextAreaElement | null>(null)
  const endRef = React.useRef<HTMLDivElement | null>(null)
  const opener = React.useRef<HTMLElement | null>(null)
  const [announce, setAnnounce] = React.useState("")

  // Opening puts the cursor in the box and remembers what to hand focus back to.
  React.useEffect(() => {
    if (!isOpen) return
    const active = document.activeElement
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null
    const t = window.setTimeout(() => boxRef.current?.focus(), 50)
    return () => window.clearTimeout(t)
  }, [isOpen])

  const closePanel = React.useCallback(() => {
    close()
    const el = opener.current
    opener.current = null
    if (el?.isConnected) el.focus()
  }, [close])

  const { messages, working } = scout
  const last = messages[messages.length - 1]
  const lastParts = (last?.role === "assistant" ? last.parts : undefined) as Part[] | undefined
  const lastPart = lastParts?.[lastParts.length - 1]
  // Thinking until words are arriving: before the first word, and again while a step runs.
  const thinking =
    working && (!lastParts || !hasWords(lastParts) || (lastPart?.type.startsWith("tool-") ?? false) || lastPart?.type === "step-start")

  React.useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" })
  }, [messages, thinking])

  // Screen readers hear "Scout is thinking" once, then the whole answer when it is complete.
  const wasWorking = React.useRef(false)
  React.useEffect(() => {
    if (working && !wasWorking.current) setAnnounce("Scout is thinking")
    if (!working && wasWorking.current) {
      const words = (lastParts ?? [])
        .filter((p) => p.type === "text")
        .map((p) => p.text ?? "")
        .join(" ")
        .replace(/\[([^\]]+)\]\(donor:[^)]+\)/g, "$1")
        .replace(/\*\*/g, "")
      setAnnounce(words ? `Scout: ${words}` : "")
    }
    wasWorking.current = working
  }, [working, lastParts])

  if (!isOpen) return null

  const seen = viewLine(view, donorName)
  const empty = messages.length === 0 && !working && !scout.loading

  return (
    <aside
      aria-label="Scout"
      data-testid="scout-panel"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return
        // A menu opened from the panel is drawn outside it; its Escape closes the menu, not Scout.
        if (!e.currentTarget.contains(e.target as Node)) return
        e.preventDefault()
        closePanel()
      }}
      className={cn(
        "flex min-h-0 flex-col bg-background text-base leading-6 text-ink",
        "xl:relative xl:w-[400px] xl:shrink-0 xl:border-l xl:border-border",
        "max-xl:absolute max-xl:inset-y-0 max-xl:right-0 max-xl:z-30 max-xl:w-[400px] max-xl:border-l max-xl:border-border max-xl:shadow-[0_12px_32px_rgb(20_19_46/0.16)]",
        "max-md:fixed max-md:inset-0 max-md:z-50 max-md:w-full max-md:border-l-0 max-md:shadow-none"
      )}
    >
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border pr-2 pl-5">
        <ScoutDot />
        <h2 className="m-0 flex-1 text-base leading-6 font-bold">Scout</h2>
        <EarlierMenu />
        {messages.length > 0 && (
          <button type="button" data-testid="scout-new-chat" onClick={scout.newChat} className={TEXT_BUTTON}>
            New chat
          </button>
        )}
        <button type="button" aria-label="Close Scout" data-testid="scout-close" onClick={closePanel} className={ICON_BUTTON}>
          <X size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
      <p data-testid="scout-sees" className="m-0 shrink-0 truncate bg-surface px-5 py-2 text-sm leading-5 text-ink-2">
        {seen.lead}
        {seen.name && (
          <>
            {" "}
            <span className="font-semibold text-ink">{seen.name}</span>
          </>
        )}
      </p>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-6">
        {scout.loading ? (
          <div aria-busy="true" className="flex flex-col gap-3">
            <span className="sr-only">Loading the conversation</span>
            <span className="h-4 w-3/4 rounded bg-surface-2 motion-safe:animate-pulse" />
            <span className="h-4 w-full rounded bg-surface-2 motion-safe:animate-pulse" />
            <span className="h-4 w-2/3 rounded bg-surface-2 motion-safe:animate-pulse" />
          </div>
        ) : empty ? (
          <div className="flex flex-col gap-5">
            <div className="flex min-w-0 gap-3">
              <ScoutDot className="mt-[9px]" />
              <p data-testid="scout-opening" className="font-scout m-0 text-[17px] leading-[27px]">
                {emptyLine(view, donorName)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {suggestionsFor(view, donorName).map((s) => (
                <button
                  key={s}
                  type="button"
                  data-testid="scout-suggestion"
                  disabled={scout.capHit}
                  onClick={() => scout.ask(s)}
                  className="min-h-11 cursor-pointer rounded-full border-[1.5px] border-border-strong bg-background px-4 py-2 text-left text-sm leading-5 font-semibold text-ink transition-colors duration-150 ease-out hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((message, i) => (
              <ScoutMessage
                key={message.id}
                message={message}
                streaming={scout.streaming && i === messages.length - 1 && message.role === "assistant"}
                latest={i === messages.length - 1 && !working}
                onReply={scout.ask}
                onOpenDonor={(id) => router.push(`/dashboard/donors/${id}`)}
              />
            ))}
            {thinking && <ScoutThinking words={workingWords(lastParts)} />}
            {scout.failed && (
              <div data-testid="scout-failed" className="flex flex-col items-start gap-1">
                <div className="flex min-w-0 gap-3">
                  <ScoutDot className="mt-[9px]" />
                  <p className="font-scout m-0 text-[17px] leading-[27px]">I couldn&rsquo;t answer that just now.</p>
                </div>
                {!scout.capHit && (
                  <button type="button" onClick={scout.retry} className={cn(TEXT_BUTTON, "ml-2.5")}>
                    Try again
                  </button>
                )}
              </div>
            )}
            {scout.stopped && <p className="m-0 text-sm text-ink-2">Stopped.</p>}
          </>
        )}
        <div ref={endRef} />
      </div>

      <Composer boxRef={boxRef} />
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
    </aside>
  )
}
