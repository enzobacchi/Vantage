"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"
import {
  Banknote,
  ChartColumn,
  CheckSquare,
  FileText,
  Flag,
  House,
  LayoutDashboard,
  Link2,
  Mail,
  Map,
  MapPin,
  MessageCircle,
  MessageSquare,
  PenLine,
  Plus,
  Route,
  Settings,
  Target,
  Users,
} from "lucide-react"

import { searchDonors, type SearchDonorResult } from "@/app/actions/search"
import { useAppShell } from "@/components/app-shell"
import { useChatOverlay } from "@/components/chat/chat-provider"
import { useNav, type NavView } from "@/components/nav-context"
import { useQuickLog } from "@/components/touchpoints/quick-log"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { ScoutDot } from "@/components/v2/scout-dot"
import { ScoutMessage, ScoutThinking, TEXT_BUTTON } from "@/components/v2/scout/scout-messages"
import { useScoutIfMounted } from "@/components/v2/scout/scout-session"
import { needsPanel, QUICK_ANSWER_MAX_CHARS, wordsOf, workingWords, type Part } from "@/lib/scout/parts"
import { V2_WINDOW_TOP } from "@/components/v2/phone/window-fit"
import { isQuestion } from "@/lib/capture/question"
import { ADD_GIFT_HREF } from "@/lib/giving/add-gift"

const CaptureWindow = dynamic(
  () => import("@/components/v2/capture/capture-window").then((m) => m.CaptureWindow),
  { ssr: false }
)

const DEBOUNCE_MS = 200

/** A donor row's entry value: the id, since two donors can share a name. */
const donorValue = (id: string) => `donor:${id}`

/** Experience v2: the entry that sends the typed sentence to Scout. */
const SCOUT_ASK = "scout-ask"
const SCOUT_LOG = "scout-log"
/** Experience v2: the entry that opens the capture window with the typed sentence. */
const CAPTURE_LOG = "capture-log"

function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = React.useState(value)
  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return debounced
}

type CaptureSeed = { text: string; read: boolean; listen: boolean; nonce: number }

type CommandMenuContextType = {
  open: boolean
  setOpen: (open: boolean) => void
  captureOpen: boolean
  setCaptureOpen: (open: boolean) => void
  captureSeed: CaptureSeed | null
  /**
   * Close the search window and open the capture window, optionally with a sentence to start from,
   * or listening (the capture bar's microphone).
   */
  openCapture: (text?: string, opts?: { listen?: boolean }) => void
}

const CommandMenuContext = React.createContext<CommandMenuContextType | undefined>(undefined)

export function CommandMenuProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false)
  const [captureOpen, setCaptureOpen] = React.useState(false)
  const [captureSeed, setCaptureSeed] = React.useState<CaptureSeed | null>(null)

  const openCapture = React.useCallback((text?: string, opts?: { listen?: boolean }) => {
    const t = text ?? ""
    const listen = opts?.listen === true
    setOpen(false)
    setCaptureSeed((prev) => ({ text: t, read: !listen && t.trim() !== "", listen, nonce: (prev?.nonce ?? 0) + 1 }))
    setCaptureOpen(true)
  }, [])

  const value = React.useMemo(
    () => ({ open, setOpen, captureOpen, setCaptureOpen, captureSeed, openCapture }),
    [open, captureOpen, captureSeed, openCapture]
  )

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    document.addEventListener("keydown", down)
    return () => document.removeEventListener("keydown", down)
  }, [])

  return (
    <CommandMenuContext.Provider value={value}>
      {children}
    </CommandMenuContext.Provider>
  )
}

export function useCommandMenu() {
  const ctx = React.useContext(CommandMenuContext)
  if (ctx === undefined) {
    throw new Error("useCommandMenu must be used within CommandMenuProvider")
  }
  return ctx
}

export function CommandMenu() {
  const router = useRouter()
  const { setActiveView, openDonor } = useNav()
  const { open: chatOpen, openWithMessage } = useChatOverlay()
  const { ui, openFeedback } = useAppShell()
  const v2 = ui === "v2"
  const quickLog = useQuickLog()
  const { open, setOpen, captureOpen, setCaptureOpen, captureSeed, openCapture } = useCommandMenu()
  // v2: Scout's conversation, so a question can be answered here, under the box.
  const scout = useScoutIfMounted()
  // `search` is what was typed. `highlighted` is the entry the arrow keys are on (the
  // dialog's own `value`): the two are different things and were once wired as one.
  const [search, setSearch] = React.useState("")
  const [highlighted, setHighlighted] = React.useState("")
  // v2: an Enter pressed before the donor lookup answered. It is acted on when the answer arrives.
  const enterQueued = React.useRef(false)
  const [results, setResults] = React.useState<{
    query: string
    donors: SearchDonorResult[]
    failed: boolean
  } | null>(null)
  const debouncedSearch = useDebouncedValue(search, DEBOUNCE_MS)
  // Raised to look the same text up again after a lookup that could not get through.
  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    const query = debouncedSearch.trim()
    if (!query) {
      setResults(null)
      return
    }
    let cancelled = false
    searchDonors(query)
      .then((found) => {
        if (!cancelled) setResults({ query, donors: found, failed: false })
      })
      // The action never throws, but the request can fail to arrive (network drop, expired
      // session, a new release mid-visit). Answer anyway, or "Searching…" stays up for good.
      .catch(() => {
        if (!cancelled) setResults({ query, donors: [], failed: true })
      })
    return () => {
      cancelled = true
    }
  }, [debouncedSearch, attempt])

  const typed = search.trim()
  const answer = typed && results?.query === typed ? results : null
  // Null while the lookup for the current text is still on its way.
  const donors = answer ? answer.donors : null
  const lookupFailed = answer?.failed === true
  const firstDonorId = donors?.[0]?.id
  // v2: where Enter on a sentence goes when no donor matches: a question to Scout, a statement to capture.
  const sendTo = typed && isQuestion(typed) ? SCOUT_ASK : CAPTURE_LOG

  // Results arrive at the top of the list with the first one highlighted, so Enter opens it.
  React.useEffect(() => {
    if (firstDonorId) setHighlighted(donorValue(firstDonorId))
  }, [firstDonorId, typed])

  // v2: when the lookup answered with no donor (or could not answer), the highlight goes to
  // the entry the sentence belongs to (a question to Scout, a statement to capture), so Enter sends it there.
  React.useEffect(() => {
    if (v2 && typed && donors !== null && donors.length === 0) setHighlighted(sendTo)
  }, [v2, typed, donors, sendTo])

  const endQuick = scout?.endQuick
  // However the box was closed (an entry, Escape, Cmd+K), it opens empty next time.
  React.useEffect(() => {
    if (!open) {
      setSearch("")
      setHighlighted("")
      enterQueued.current = false
      endQuick?.()
    }
  }, [open, endQuick])

  // v2: a question is answered in this window. Without Scout's conversation (never in v2) it goes to the window.
  const askQuick = scout?.askQuick
  const askHere = React.useCallback(
    (text: string) => {
      // Scout busy with another answer: the question waits its turn in the panel instead of being lost.
      if (askQuick?.(text)) return
      setOpen(false)
      openWithMessage(text)
    },
    [askQuick, setOpen, openWithMessage]
  )

  // v2: a quick answer is words only. A card, a chart, something to save or a long answer moves to
  // the panel, where there is room for it and where saving is confirmed.
  const quick = scout?.quick === true
  const quickLast = quick ? scout.messages[scout.messages.length - 1] : undefined
  const quickParts = (quickLast?.role === "assistant" ? quickLast.parts : undefined) as Part[] | undefined
  const quickTooBig =
    quick && (needsPanel(quickParts) || (!scout.working && wordsOf(quickParts).length > QUICK_ANSWER_MAX_CHARS))
  React.useEffect(() => {
    if (!open || !quickTooBig) return
    setOpen(false)
    chatOpen()
  }, [open, quickTooBig, setOpen, chatOpen])

  const run = React.useCallback(
    (fn: () => void) => {
      setOpen(false)
      fn()
    },
    [setOpen]
  )

  const goToDonor = React.useCallback(
    (id: string) => {
      // v2: straight to the profile. v1: the donors list with that donor's side sheet open.
      run(() => (v2 ? router.push(`/dashboard/donors/${id}`) : openDonor(id)))
    },
    [run, openDonor, v2, router]
  )

  // v2: the queued Enter does what Enter would do now: the first donor, or the sentence to Scout.
  React.useEffect(() => {
    if (!enterQueued.current || donors === null) return
    enterQueued.current = false
    if (firstDonorId) goToDonor(firstDonorId)
    else if (isQuestion(typed)) askHere(typed)
    else openCapture(typed)
  }, [donors, firstDonorId, typed, goToDonor, askHere, openCapture])

  const donorGroup = (
    <CommandGroup heading="Donors">
      {donors === null ? (
        <CommandItem disabled>
          <Spinner className="mr-2 size-4" />
          Searching…
        </CommandItem>
      ) : lookupFailed ? (
        <CommandItem disabled>
          {v2 ? "Couldn't search donors." : "Couldn't search donors. Press Enter to try again."}
        </CommandItem>
      ) : donors.length === 0 ? (
        <CommandItem disabled>
          No donors found
        </CommandItem>
      ) : (
        donors.map((d) => (
          <CommandItem
            key={d.id}
            value={donorValue(d.id)}
            onSelect={() => goToDonor(d.id)}
          >
            <Users className="mr-2 size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">
              {d.display_name ?? "Unknown"}
            </span>
            {d.total_lifetime_value != null && (
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                {typeof d.total_lifetime_value === "number"
                  ? `$${d.total_lifetime_value.toLocaleString()}`
                  : `$${Number(d.total_lifetime_value).toLocaleString()}`}
              </span>
            )}
          </CommandItem>
        ))
      )}
    </CommandGroup>
  )

  if (v2) {
    const goTo = (view: NavView) => () => run(() => setActiveView(view))
    const push = (href: string) => () => run(() => router.push(href))
    const askRow = (
      <CommandItem
        key={SCOUT_ASK}
        value={SCOUT_ASK}
        onSelect={() => (typed ? askHere(typed) : run(chatOpen))}
      >
        <ScoutDot className="mr-2" />
        <span className="truncate">{typed ? `Ask Scout: \u201c${typed}\u201d` : "Ask Scout"}</span>
      </CommandItem>
    )
    const logRow = (
      <CommandItem key={CAPTURE_LOG} value={CAPTURE_LOG} onSelect={() => openCapture(typed || undefined)}>
        <PenLine className="mr-2 size-4" strokeWidth={1.75} />
        <span className="truncate">{typed ? `Log this: \u201c${typed}\u201d` : "Tell Scout what happened"}</span>
      </CommandItem>
    )
    return (
      <>
        <CommandDialog
          open={open}
          onOpenChange={setOpen}
          title="Capture"
          description="Search donors, ask Scout, log a touchpoint or go somewhere"
          className={V2_WINDOW_TOP}
          value={highlighted}
          onValueChange={setHighlighted}
          filter={() => 1}
        >
          <CommandInput
            placeholder="Tell Scout what happened, or ask anything"
            value={search}
            onValueChange={(text) => {
              setSearch(text)
              enterQueued.current = false
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing || e.keyCode === 229 || !typed) return
              // With an answer showing there are no rows: Enter asks what is in the box now.
              if (quick) {
                e.preventDefault()
                askHere(typed)
                return
              }
              // Until the donor lookup answers, the highlight is still on a menu entry: hold Enter
              // and act on it when the answer arrives, so nobody has to press it twice.
              if (donors === null) {
                e.preventDefault()
                enterQueued.current = true
              }
            }}
          />
          {quick && scout && (
            <div data-testid="quick-answer" className="flex max-h-[min(420px,60dvh)] flex-col gap-3 overflow-y-auto px-5 pt-5 pb-3 text-base leading-6 text-ink">
              {quickLast?.role === "assistant" && (
                <ScoutMessage
                  message={quickLast}
                  streaming={scout.streaming}
                  latest={false}
                  onReply={() => {}}
                  onOpenDonor={(id) => run(() => router.push(`/dashboard/donors/${id}`))}
                />
              )}
              {scout.working && !wordsOf(quickParts).trim() && <ScoutThinking words={workingWords(quickParts)} />}
              {scout.failed && (
                <p data-testid="quick-failed" className="font-scout m-0 text-[17px] leading-[27px]">
                  I couldn&rsquo;t answer that just now.
                </p>
              )}
              <p aria-live="polite" className="sr-only">
                {scout.working ? "Scout is thinking" : wordsOf(quickParts).replace(/\[([^\]]+)\]\(donor:[^)]+\)/g, "$1").replace(/\*\*/g, "")}
              </p>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  data-testid="quick-keep-talking"
                  className={TEXT_BUTTON}
                  onClick={() => run(chatOpen)}
                >
                  Keep talking
                </button>
                {scout.failed && (
                  <button type="button" className={TEXT_BUTTON} onClick={scout.retry}>
                    Try again
                  </button>
                )}
                <button
                  type="button"
                  data-testid="quick-done"
                  className={cn(TEXT_BUTTON, "text-ink-2")}
                  onClick={() => setOpen(false)}
                >
                  Done
                </button>
              </div>
            </div>
          )}
          {/* The list stays mounted under an answer (hidden): cmdk fails if its list is removed while open. */}
          <CommandList className={cn("max-h-[320px] max-md:max-h-[min(320px,40dvh)]", quick && "hidden")}>
            <CommandEmpty>No results found.</CommandEmpty>
            {typed && (
              <>
                {donorGroup}
                <CommandSeparator />
              </>
            )}
            <CommandGroup heading="Scout">
              {typed && sendTo === SCOUT_ASK ? [askRow, logRow] : [logRow, askRow]}
              {quickLog.enabled && (
                <CommandItem value={SCOUT_LOG} onSelect={() => run(() => quickLog.open())}>
                  <PenLine className="mr-2 size-4" strokeWidth={1.75} />
                  Log a touchpoint
                </CommandItem>
              )}
              <CommandItem onSelect={() => run(openFeedback)}>
                <MessageCircle className="mr-2 size-4" strokeWidth={1.75} />
                Send feedback
              </CommandItem>
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="Navigation">
              <CommandItem onSelect={goTo("dashboard")}>
                <House className="mr-2 size-4" strokeWidth={1.75} />
                Home
              </CommandItem>
              <CommandItem onSelect={goTo("donor-crm")}>
                <Users className="mr-2 size-4" strokeWidth={1.75} />
                Donors
              </CommandItem>
              <CommandItem onSelect={goTo("donor-map")}>
                <Map className="mr-2 size-4" strokeWidth={1.75} />
                Donor map
              </CommandItem>
              <CommandItem onSelect={goTo("tasks")}>
                <CheckSquare className="mr-2 size-4" strokeWidth={1.75} />
                Tasks
              </CommandItem>
              <CommandItem onSelect={push("/dashboard/pipeline")}>
                <Target className="mr-2 size-4" strokeWidth={1.75} />
                Major gifts
              </CommandItem>
              <CommandItem onSelect={goTo("donations")}>
                <Banknote className="mr-2 size-4" strokeWidth={1.75} />
                Giving
              </CommandItem>
              <CommandItem onSelect={push(ADD_GIFT_HREF)}>
                <Plus className="mr-2 size-4" strokeWidth={1.75} />
                Add a gift by hand
              </CommandItem>
              <CommandItem onSelect={push("/dashboard/campaigns")}>
                <Flag className="mr-2 size-4" strokeWidth={1.75} />
                Campaigns
              </CommandItem>
              <CommandItem onSelect={push("/dashboard/grants")}>
                <FileText className="mr-2 size-4" strokeWidth={1.75} />
                Grants
              </CommandItem>
              <CommandItem onSelect={push("/dashboard/mailings")}>
                <Mail className="mr-2 size-4" strokeWidth={1.75} />
                Mailings
              </CommandItem>
              <CommandItem onSelect={goTo("saved-reports")}>
                <ChartColumn className="mr-2 size-4" strokeWidth={1.75} />
                Reports
              </CommandItem>
              <CommandItem onSelect={push("/dashboard/routes")}>
                <Route className="mr-2 size-4" strokeWidth={1.75} />
                Route planner
              </CommandItem>
              <CommandItem onSelect={push("/settings?tab=integrations")}>
                <Link2 className="mr-2 size-4" strokeWidth={1.75} />
                Connections
              </CommandItem>
              <CommandItem onSelect={goTo("settings")}>
                <Settings className="mr-2 size-4" strokeWidth={1.75} />
                Settings
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </CommandDialog>
        {/* Mounted the first time it opens (the seed is set then), then kept so a draft survives closing. */}
        {captureSeed !== null && (
          <CaptureWindow
            open={captureOpen}
            onOpenChange={setCaptureOpen}
            seed={captureSeed}
            onOpenQuickLog={quickLog.enabled ? () => quickLog.open() : undefined}
            onAskScout={(t) => openWithMessage(t)}
            onSaved={quickLog.changed}
          />
        )}
      </>
    )
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Command Center"
      description="Navigate, search donors, or run quick actions"
      value={highlighted}
      onValueChange={setHighlighted}
      filter={() => 1}
    >
      <CommandInput
        placeholder="Type a command or search donors..."
        value={search}
        onValueChange={setSearch}
        onKeyDown={(e) => {
          // An Enter that ends input-method composition is not ours (same test cmdk uses).
          if (e.key !== "Enter" || e.nativeEvent.isComposing || e.keyCode === 229 || !typed) return
          if (lookupFailed && !v2) {
            // The lookup could not get through: Enter tries the same text again.
            e.preventDefault()
            setResults(null)
            setAttempt((n) => n + 1)
          } else if (donors === null) {
            // Until the lookup answers, the highlight is still on a menu entry: hold Enter
            // rather than jump to "Dashboard" for someone who typed a name.
            e.preventDefault()
          }
        }}
      />
      <CommandList className="max-h-[320px]">
        <CommandEmpty>No results found.</CommandEmpty>
        {typed && (
          <>
            {donorGroup}
            <CommandSeparator />
          </>
        )}
        <CommandGroup heading="Navigation">
          <CommandItem
            onSelect={() => run(() => setActiveView("dashboard"))}
          >
            <LayoutDashboard className="mr-2 size-4" />
            Dashboard
          </CommandItem>
          <CommandItem
            onSelect={() => run(() => setActiveView("donor-crm"))}
          >
            <Users className="mr-2 size-4" />
            Donor CRM
          </CommandItem>
          <CommandItem
            onSelect={() => run(() => setActiveView("donor-map"))}
          >
            <Map className="mr-2 size-4" />
            Donor Map
          </CommandItem>
          <CommandItem
            onSelect={() => run(() => router.push("/dashboard/routes"))}
          >
            <Route className="mr-2 size-4" />
            Route Planner
          </CommandItem>
          <CommandItem
            onSelect={() => run(() => setActiveView("settings"))}
          >
            <Settings className="mr-2 size-4" />
            Settings
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Quick Actions">
          {quickLog.enabled && (
            <CommandItem onSelect={() => run(() => quickLog.open())}>
              <PenLine className="mr-2 size-4" />
              Log a touchpoint
            </CommandItem>
          )}
          <CommandItem
            onSelect={() => run(() => setActiveView("donor-crm"))}
          >
            <Users className="mr-2 size-4" />
            Add New Donor
          </CommandItem>
          <CommandItem
            onSelect={() => run(() => router.push("/dashboard/routes"))}
          >
            <MapPin className="mr-2 size-4" />
            Plan a Route
          </CommandItem>
          <CommandItem
            onSelect={() => run(() => chatOpen())}
          >
            <MessageSquare className="mr-2 size-4" />
            Chat with AI
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
