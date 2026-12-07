"use client"

import * as React from "react"
import { Check, X } from "lucide-react"
import { toast } from "sonner"

import {
  getCapturePersonV2,
  readCaptureV2,
  saveCaptureV2,
  undoCaptureV2,
  type CaptureKindOption,
} from "@/app/actions/capture"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { Chip } from "@/components/v2/chip"
import { useReturnFocus } from "@/components/v2/return-focus"
import { ScoutLine } from "@/components/v2/scout-line"
import { cardMeters, choosePerson } from "@/lib/capture/resolve"
import { toSaveCards } from "@/lib/capture/save"
import { giftAmountIn, heardSummary, saveBlockedReason, savedSentence } from "@/lib/capture/scout"
import type {
  CaptureCard as CardData,
  CapturePerson,
  CardWritten,
  DueCheckIn,
  MeterBefore,
} from "@/lib/capture/types"
import { localDate } from "@/lib/home/week"
import { appendTranscript } from "@/lib/capture/voice"

import { CaptureActions } from "./capture-actions"
import { CaptureCard, cardNames } from "./capture-card"
import { CaptureNote } from "./capture-note"
import { CaptureSkeleton } from "./capture-skeleton"
import { useVoiceNote } from "./use-voice-note"
import { VoiceControl } from "./voice-control"
import { useVoiceAvailable } from "./voice-support"

type Phase = "idle" | "reading" | "read" | "saving" | "saved" | "discarded"
type ReadError = null | "unreadable" | "unavailable" | "rate_limited" | "disabled"

/** Everything a read produced, plus the edits made to it. Held whole so Discard and Undo can put it back. */
type Draft = {
  cards: CardData[]
  /** Keys of cards taken off the list ("Put it back" restores them). */
  removed: string[]
  people: Record<string, CapturePerson>
  dueCheckIns: Record<string, DueCheckIn[]>
  meters: MeterBefore | null
  kinds: CaptureKindOption[]
  /** Everyone the typed words could be, per card, so "Not the right Ruth" can list them again. */
  candidates: Record<string, { ids: string[]; count: number }>
  heardNothing: boolean
  giftMentioned: boolean
  tooMany: boolean
  /** The one dollar amount in the note as read, for Scout's sentence about gifts. */
  giftAmount: number | null
}

type SaveGroup = { saveId: string; written: CardWritten[] }

const TOO_LATE =
  "It's been more than ten minutes, so this can't be undone here. Each touchpoint can be removed from the person's timeline."
const UNDONE = "Undone. Nothing from this note is saved."
const UNAVAILABLE = "This isn't available right now."

export interface CaptureWindowProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /**
   * Text to put in the note when the window is opened from the search window; `read` reads it at once,
   * `listen` starts the microphone (the capture bar's mic).
   */
  seed: { text: string; read: boolean; listen?: boolean; nonce: number } | null
  onOpenQuickLog?: () => void
  onAskScout?: (text: string) => void
  onSaved?: () => void
}

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

function seconds(n: number): string {
  return `${n} second${n === 1 ? "" : "s"}`
}

/** A person's check-in belongs to one card only: a second card for the same person has none to tick. */
function keepOneCheckIn(cards: CardData[]): CardData[] {
  const seen = new Set<string>()
  return cards.map((c) => {
    if (!c.checkIn) return c
    if (seen.has(c.checkIn.interactionId)) return { ...c, checkIn: null, checkInTicked: false }
    seen.add(c.checkIn.interactionId)
    return c
  })
}

export function CaptureWindow({ open, onOpenChange, seed, onOpenQuickLog, onAskScout, onSaved }: CaptureWindowProps) {
  const returnFocus = useReturnFocus()
  const noteRef = React.useRef<HTMLTextAreaElement | null>(null)
  const lineRef = React.useRef<HTMLDivElement | null>(null)
  const savedRef = React.useRef<HTMLDivElement | null>(null)
  const readSeq = React.useRef(0)
  const saveIdRef = React.useRef<string | null>(null)
  const toastedRef = React.useRef(false)
  const seenNonce = React.useRef<number | null>(null)

  const [note, setNote] = React.useState("")
  const [phase, setPhase] = React.useState<Phase>("idle")
  const [error, setError] = React.useState<ReadError>(null)
  const [retryAfter, setRetryAfter] = React.useState(0)
  const [stale, setStale] = React.useState(false)
  const [draft, setDraft] = React.useState<Draft | null>(null)
  /** A short sans line above the cards ("Undone. …"), cleared by the next read or save. */
  const [notice, setNotice] = React.useState<string | null>(null)
  const [actionError, setActionError] = React.useState<string | null>(null)
  const [discarded, setDiscarded] = React.useState<{ note: string; draft: Draft | null } | null>(null)
  const [saves, setSaves] = React.useState<SaveGroup[]>([])
  const [readyNames, setReadyNames] = React.useState<string[]>([])
  const [failed, setFailed] = React.useState<Record<string, string>>({})
  const [preSave, setPreSave] = React.useState<Draft | null>(null)
  const [undoGone, setUndoGone] = React.useState(false)
  const [undoing, setUndoing] = React.useState(false)
  const [focusNonce, setFocusNonce] = React.useState(0)
  const [savedNonce, setSavedNonce] = React.useState(0)

  // The newest state, for callbacks that outlive a render (a read that finishes later, the seed, the toast).
  const latest = React.useRef({ note, phase, draft, saves })
  React.useEffect(() => {
    latest.current = { note, phase, draft, saves }
  })

  // ── Voice ────────────────────────────────────────────────────────────────

  const voiceOn = useVoiceAvailable()
  const voice = useVoiceNote((words) => {
    // Not onNoteChange: that settles the voice status, and "Check the words, then Read it." must stay.
    applyNote(appendTranscript(latest.current.note, words))
    // The cursor goes to the end of the words, ready to check them.
    requestAnimationFrame(() => {
      const el = noteRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    })
  })
  const voicePhase = voice.phase.name
  const voiceBusy = voicePhase === "starting" || voicePhase === "listening" || voicePhase === "writing"
  const listening = voicePhase === "starting" || voicePhase === "listening"
  const voiceRef = React.useRef(voice)
  React.useEffect(() => {
    voiceRef.current = voice
  })

  const today = localDate(new Date(), browserTimeZone())

  // ── Derived ──────────────────────────────────────────────────────────────

  const removed = React.useMemo(() => new Set(draft?.removed ?? []), [draft?.removed])
  const active = React.useMemo(() => (draft ? draft.cards.filter((c) => !removed.has(c.key)) : []), [draft, removed])
  const labels = React.useMemo(() => cardNames(active, draft?.people ?? {}), [active, draft?.people])
  const meters = React.useMemo(() => {
    if (!draft) return {}
    const pointsFor = (key: string) => draft.kinds.find((k) => k.key === key)?.points ?? 0
    return cardMeters(active, draft.meters, pointsFor)
  }, [active, draft])

  const blockedReason = draft ? (active.length === 0 ? "Put a card back first." : saveBlockedReason(active, draft.people)) : null
  const hasSaved = saves.length > 0

  const savedLine = React.useMemo(() => {
    if (!hasSaved || !draft) return ""
    const written = saves.flatMap((g) => g.written)
    const followUpDates = written.flatMap((w) => {
      const date = w.followUpId ? draft.cards.find((c) => c.key === w.key)?.followUp?.date : undefined
      return date ? [date] : []
    })
    return savedSentence({
      count: written.filter((w) => w.touchpointId !== null).length,
      readyNames,
      followUpDates,
      checkInDone: written.some((w) => w.checkInId),
    })
  }, [hasSaved, draft, saves, readyNames])

  const summary = React.useMemo(() => {
    if (!draft) return null
    if (draft.cards.length > 0 && active.length === 0) return "Nothing left to save."
    return heardSummary({
      cards: active,
      heardNothing: draft.heardNothing,
      giftMentioned: draft.giftMentioned,
      tooMany: draft.tooMany,
      giftAmount: draft.giftAmount,
    })
  }, [draft, active])

  const showLine = summary !== null && (phase === "read" || phase === "saving") && !hasSaved
  const lineId = React.useId()

  // ── Reading ──────────────────────────────────────────────────────────────

  const read = React.useCallback(
    async (text: string) => {
      const id = ++readSeq.current
      setPhase("reading")
      setError(null)
      setNotice(null)
      setActionError(null)
      setDiscarded(null)
      const backTo: Phase = latest.current.draft ? "read" : "idle"
      let res: Awaited<ReturnType<typeof readCaptureV2>>
      try {
        res = await readCaptureV2({ text, timeZone: browserTimeZone() })
      } catch {
        if (id !== readSeq.current) return
        setError("unavailable")
        setPhase(backTo)
        return
      }
      if (id !== readSeq.current) return
      if (!res.ok) {
        setPhase(backTo)
        if (res.reason === "rate_limited") {
          setRetryAfter(res.retryAfterSeconds)
          setError("rate_limited")
        } else if (res.reason === "disabled" || res.reason === "unauthorized") {
          setError("disabled")
        } else if (res.reason === "unreadable" || res.reason === "invalid") {
          setError("unreadable")
        } else {
          setError("unavailable")
        }
        return
      }
      const data = res.data
      const candidates: Draft["candidates"] = {}
      for (const c of data.cards) {
        if (c.person.status === "choose") candidates[c.key] = { ids: c.person.candidateIds, count: c.person.matchCount }
      }
      setDraft({
        cards: data.cards,
        removed: [],
        people: data.people,
        dueCheckIns: data.dueCheckIns,
        meters: data.meters,
        kinds: data.kinds,
        candidates,
        heardNothing: data.heardNothing,
        giftMentioned: data.giftMentioned,
        tooMany: data.tooMany,
        giftAmount: giftAmountIn(text),
      })
      setSaves([])
      setReadyNames([])
      setFailed({})
      setPreSave(null)
      setUndoGone(false)
      setStale(false)
      saveIdRef.current = crypto.randomUUID()
      toastedRef.current = false
      setPhase("read")
      setFocusNonce((n) => n + 1)
    },
    []
  )

  function readNote() {
    if (phase === "reading" || phase === "saving" || voiceBusy) return
    voice.settle()
    void read(note)
  }

  // A new seed replaces the note only when there is nothing to lose.
  React.useEffect(() => {
    if (!seed || seenNonce.current === seed.nonce) return
    seenNonce.current = seed.nonce
    const now = latest.current
    const nothingToLose = (now.note.trim() === "" && !now.draft) || now.phase === "saved" || now.phase === "discarded"
    // The microphone always starts; spoken words are added after whatever is in the note.
    if (seed.listen) void Promise.resolve().then(() => voiceRef.current.start())
    if (!nothingToLose) return
    void Promise.resolve().then(() => {
      readSeq.current += 1
      setDraft(null)
      setSaves([])
      setReadyNames([])
      setFailed({})
      setPreSave(null)
      setUndoGone(false)
      setStale(false)
      setError(null)
      setNotice(null)
      setActionError(null)
      setDiscarded(null)
      setPhase("idle")
      setNote(seed.text)
      if (seed.read && seed.text.trim() !== "") void read(seed.text)
    })
  }, [seed, read])

  // Focus moves to Scout's line when the cards arrive, and to the green line once they are saved.
  React.useEffect(() => {
    if (focusNonce > 0) lineRef.current?.focus()
  }, [focusNonce])
  React.useEffect(() => {
    if (savedNonce > 0) savedRef.current?.focus()
  }, [savedNonce])

  // ── Editing the cards ────────────────────────────────────────────────────

  /** Typed: the voice status ("Check the words…", an error) has done its job. */
  function onNoteChange(value: string) {
    applyNote(value)
    voiceRef.current.settle()
  }

  function applyNote(value: string) {
    setNote(value)
    setNotice(null)
    if (draft && phase === "read") setStale(true)
  }

  function updateCard(next: CardData) {
    setDraft((cur) => (cur ? { ...cur, cards: cur.cards.map((c) => (c.key === next.key ? next : c)) } : cur))
  }

  function setRemoved(key: string, gone: boolean) {
    setDraft((cur) => {
      if (!cur) return cur
      const rest = cur.removed.filter((k) => k !== key)
      return { ...cur, removed: gone ? [...rest, key] : rest }
    })
  }

  async function choosePersonFor(key: string, personId: string): Promise<boolean> {
    const current = latest.current.draft
    if (!current) return false
    let fetched: { person: CapturePerson; dueCheckIns: DueCheckIn[]; meter: { fill: number; capacity: number } | null } | null = null
    if (!current.people[personId]) {
      try {
        const res = await getCapturePersonV2({ personId, timeZone: browserTimeZone() })
        if (!res.ok) return false
        fetched = res.data
      } catch {
        return false
      }
    }
    const got = fetched
    setDraft((cur) => {
      if (!cur) return cur
      const people = got ? { ...cur.people, [personId]: got.person } : cur.people
      const dueCheckIns = got ? { ...cur.dueCheckIns, [personId]: got.dueCheckIns } : cur.dueCheckIns
      const meters = got?.meter && cur.meters ? { ...cur.meters, [personId]: got.meter } : cur.meters
      const cards = keepOneCheckIn(cur.cards.map((c) => (c.key === key ? choosePerson(c, personId, dueCheckIns) : c)))
      return { ...cur, people, dueCheckIns, meters, cards }
    })
    return true
  }

  // ── Save, retry and undo ─────────────────────────────────────────────────

  async function runSave(cardsToSave: CardData[]) {
    const current = latest.current.draft
    const input = toSaveCards(cardsToSave)
    if (!current || !input || input.length === 0) return
    if (!saveIdRef.current) saveIdRef.current = crypto.randomUUID()
    const saveId = saveIdRef.current
    const backTo: Phase = latest.current.saves.length > 0 ? "saved" : "read"
    if (backTo === "read") setPreSave(current)
    setPhase("saving")
    setActionError(null)
    setNotice(null)

    let res: Awaited<ReturnType<typeof saveCaptureV2>>
    try {
      res = await saveCaptureV2({ saveId, timeZone: browserTimeZone(), cards: input })
    } catch {
      // The request may have reached the server: keep the same save id so a retry cannot write twice.
      setActionError("Couldn't save. Check your connection and try again.")
      setPhase(backTo)
      return
    }
    saveIdRef.current = null
    if (!res.ok) {
      setPhase(backTo)
      if (res.reason === "disabled" || res.reason === "unauthorized") setActionError(UNAVAILABLE)
      else if (res.reason === "already_saved") {
        setActionError("This note was already saved. Check the person's timeline before saving again.")
      } else if (res.reason === "invalid") setActionError("Couldn't save. Check the cards and try again.")
      else setActionError("Couldn't save. Try again.")
      return
    }

    const { written, failed: notSaved, readyNames: ready } = res.data
    const sentKeys = new Set(input.map((c) => c.key))
    const nextFailed: Record<string, string> = {}
    for (const [key, reason] of Object.entries(failed)) if (!sentKeys.has(key)) nextFailed[key] = reason
    for (const f of notSaved) nextFailed[f.key] = f.reason || "Couldn't save this one."
    setFailed(nextFailed)
    if (written.length > 0) {
      setSaves((cur) => [...cur, { saveId, written }])
      setReadyNames((cur) => [...cur, ...ready.filter((n) => !cur.includes(n))])
      toastedRef.current = false
      setUndoGone(false)
      setPhase("saved")
      setSavedNonce((n) => n + 1)
      onSaved?.()
    } else {
      setPhase(backTo)
    }
  }

  function save() {
    if (phase !== "read" || blockedReason !== null) return
    void runSave(active)
  }

  function retryFailed() {
    if (phase !== "saved" && phase !== "read") return
    void runSave(active.filter((c) => failed[c.key] !== undefined))
  }

  type UndoOutcome = "ok" | "too_late" | "failed"

  /** Takes back whole groups, oldest first, stopping at the first that cannot be. Returns which went. */
  async function undoGroups(groups: SaveGroup[]): Promise<{ outcome: UndoOutcome; done: string[] }> {
    const done: string[] = []
    for (const group of groups) {
      try {
        const res = await undoCaptureV2({ saveId: group.saveId, written: group.written })
        if (!res.ok) return { outcome: res.reason === "too_late" ? "too_late" : "failed", done }
        done.push(group.saveId)
      } catch {
        return { outcome: "failed", done }
      }
    }
    return { outcome: "ok", done }
  }

  function applyUndo(done: string[], outcome: UndoOutcome) {
    if (done.length > 0) onSaved?.()
    const remaining = latest.current.saves.filter((g) => !done.includes(g.saveId))
    setSaves(remaining)
    if (outcome === "too_late") {
      setUndoGone(true)
      setActionError(TOO_LATE)
    } else if (outcome === "failed") {
      setActionError("Couldn't undo that. Try again.")
    }
    if (outcome === "ok" && remaining.length === 0) {
      // Back to exactly what was on the screen before Save.
      setDraft((cur) => preSave ?? cur)
      setFailed({})
      setReadyNames([])
      setPreSave(null)
      setUndoGone(false)
      setActionError(null)
      setNotice(UNDONE)
      saveIdRef.current = crypto.randomUUID()
      setPhase("read")
      setStale(false)
    }
  }

  async function undo() {
    if (undoing || saves.length === 0) return
    setUndoing(true)
    setActionError(null)
    const { outcome, done } = await undoGroups(saves)
    applyUndo(done, outcome)
    setUndoing(false)
  }

  /** Done: the note is saved, so the draft goes and the window closes. */
  function finish() {
    readSeq.current += 1
    toastedRef.current = true
    setNote("")
    setDraft(null)
    setSaves([])
    setReadyNames([])
    setFailed({})
    setPreSave(null)
    setUndoGone(false)
    setStale(false)
    setNotice(null)
    setActionError(null)
    setPhase("idle")
    onOpenChange(false)
  }

  // Saved while the window is closed (or closed before pressing Done): the same sentence as a toast, once.
  React.useEffect(() => {
    if (open || phase !== "saved" || saves.length === 0 || toastedRef.current) return
    toastedRef.current = true
    const groups = saves
    toast(savedLine, {
      duration: 10_000,
      action: {
        label: "Undo",
        onClick: () => {
          void (async () => {
            const { outcome, done } = await undoGroups(groups)
            const stillHere = latest.current.saves[0]?.saveId === groups[0]?.saveId
            if (stillHere) applyUndo(done, outcome)
            else if (done.length > 0) onSaved?.()
            if (outcome === "ok") toast(UNDONE)
            else if (outcome === "too_late") toast(TOO_LATE)
            else toast("Couldn't undo that. Try again.")
          })()
        },
      },
    })
    // The toast is built from the state at the moment the window closes; undoGroups and applyUndo read newer state through `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, phase, saves, savedLine])

  // ── Discard ──────────────────────────────────────────────────────────────

  function discard() {
    if (phase === "saving") return
    readSeq.current += 1
    setDiscarded({ note, draft })
    setNote("")
    setDraft(null)
    setStale(false)
    setError(null)
    setNotice(null)
    setActionError(null)
    setFailed({})
    setPhase("discarded")
    requestAnimationFrame(() => noteRef.current?.focus())
  }

  function bringBack() {
    if (!discarded) return
    setNote(discarded.note)
    setDraft(discarded.draft)
    setDiscarded(null)
    setPhase(discarded.draft ? "read" : "idle")
  }

  function changeSomething() {
    const el = noteRef.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      // The microphone goes off with the window; what was said still becomes words, waiting in the note.
      voice.stop()
      // "Bring it back" lasts until the window closes.
      setDiscarded(null)
      if (phase === "discarded") setPhase("idle")
    }
    onOpenChange(next)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && phase === "read" && blockedReason === null) {
      e.preventDefault()
      save()
    }
  }

  // ── Render ───────────────────────────────────────────────────────────────

  const reading = phase === "reading"
  const saving = phase === "saving"
  // Once something is saved the cards give way to the green line; a retry in flight stays in that view.
  const inSavedPhase = hasSaved && (phase === "saved" || phase === "saving")
  const failedCards = active.filter((c) => failed[c.key] !== undefined)
  const showCards = draft !== null && !reading && !inSavedPhase
  const showActions = draft !== null && !inSavedPhase && !reading && draft.cards.length > 0
  const nothingHeard = draft !== null && draft.cards.length === 0 && (phase === "read" || phase === "saving")

  function renderCard(card: CardData, position: number, total: number) {
    if (!draft) return null
    return (
      <CaptureCard
        card={card}
        position={position}
        total={total}
        label={labels[card.key] ?? card.person.typed}
        people={draft.people}
        dueCheckIns={draft.dueCheckIns}
        kinds={draft.kinds}
        meter={meters[card.key] ?? null}
        showPoints={draft.meters !== null}
        today={today}
        candidateIds={draft.candidates[card.key]?.ids ?? []}
        matchCount={draft.candidates[card.key]?.count ?? 0}
        failure={failed[card.key] ?? null}
        disabled={saving || undoing}
        onChange={updateCard}
        onChoosePerson={(id) => choosePersonFor(card.key, id)}
        onRemove={() => setRemoved(card.key, true)}
        onRetry={retryFailed}
      />
    )
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        data-testid="capture-window"
        {...(showLine ? { "aria-describedby": lineId } : {})}
        onKeyDown={onKeyDown}
        onOpenAutoFocus={(e) => {
          returnFocus.onOpenAutoFocus()
          if (noteRef.current) {
            e.preventDefault()
            noteRef.current.focus()
          }
        }}
        onCloseAutoFocus={returnFocus.onCloseAutoFocus}
        onEscapeKeyDown={(e) => {
          // Escape while listening stops listening first; a second Escape closes.
          if (listening) {
            e.preventDefault()
            if (voicePhase === "listening") voice.stop()
            else voice.cancel()
          }
        }}
        className="flex max-h-[90dvh] w-full max-w-none flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-none md:max-w-[min(720px,calc(100vw-2rem))] max-md:top-0 max-md:left-0 max-md:h-dvh max-md:max-h-dvh max-md:w-screen max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none max-md:border-0 max-md:pt-[env(safe-area-inset-top)] motion-reduce:data-[state=closed]:animate-none motion-reduce:data-[state=open]:animate-none"
      >
        <DialogHeader className="flex shrink-0 flex-row items-center justify-between gap-3 border-b border-border px-5 py-3 text-left">
          <DialogTitle className="m-0 text-lg leading-[26px] font-bold text-ink">Tell Scout what happened</DialogTitle>
          <DialogClose asChild>
            <button
              type="button"
              aria-label="Close"
              className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"
            >
              <X aria-hidden="true" className="size-5" strokeWidth={1.75} />
            </button>
          </DialogClose>
        </DialogHeader>
        <DialogDescription className="sr-only">
          Type what happened, check what Scout heard on each card, then save. Nothing is saved until you press Save.
        </DialogDescription>

        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
          <div className="flex min-w-0 flex-col gap-4 p-5">
            {!inSavedPhase && voiceOn && <VoiceControl voice={voice} />}

            {!inSavedPhase && (
              <CaptureNote
                value={note}
                onChange={onNoteChange}
                onRead={readNote}
                reading={reading}
                hasCards={draft !== null && draft.cards.length > 0}
                stale={stale}
                textareaRef={noteRef}
                voiceOn={voiceOn}
                voiceBusy={voiceBusy}
              />
            )}

            {error && (
              <div role="alert" data-testid="capture-error" className="flex flex-col gap-2 text-base text-ink">
                <p className="m-0 font-semibold text-red">
                  {error === "rate_limited"
                    ? `That's a lot of reading in a minute. Try again in ${seconds(retryAfter)}.`
                    : error === "disabled"
                      ? UNAVAILABLE
                      : "Scout couldn't read that."}
                </p>
                {(error === "unreadable" || error === "unavailable") && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={readNote} className={BTN_TEXT}>
                      Try again
                    </button>
                    {onOpenQuickLog && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false)
                          onOpenQuickLog()
                        }}
                        className={BTN_TEXT}
                      >
                        Log it by hand instead
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {actionError && (
              <p role="alert" data-testid="capture-action-error" className="m-0 text-base font-semibold text-red">
                {actionError}
              </p>
            )}

            {notice && (
              <p role="status" data-testid="capture-notice" className="m-0 text-base text-ink-2">
                {notice}
              </p>
            )}

            {discarded && phase === "discarded" && note.trim() === "" && (
              <div role="status" data-testid="capture-discarded" className="flex flex-wrap items-center gap-x-3 text-base text-ink-2">
                <span>Nothing was saved.</span>
                <button type="button" onClick={bringBack} className={BTN_TEXT}>
                  Bring it back
                </button>
              </div>
            )}

            {showLine && summary && (
              <div ref={lineRef} id={lineId} tabIndex={-1} aria-live="polite" data-testid="capture-line" className="outline-none">
                <ScoutLine dot size="summary">
                  {summary}
                </ScoutLine>
              </div>
            )}

            {nothingHeard && onAskScout && (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false)
                    onAskScout(note)
                  }}
                  className={BTN_SECONDARY}
                >
                  Ask Scout instead
                </button>
              </div>
            )}

            {inSavedPhase && hasSaved && (
              <div
                ref={savedRef}
                tabIndex={-1}
                role="status"
                data-testid="capture-saved"
                className="flex flex-col gap-3 rounded-xl bg-green-soft p-4 outline-none md:flex-row md:items-center"
              >
                <p className="m-0 flex min-w-0 flex-1 items-start gap-3 text-base leading-6 text-ink">
                  <Check aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-green" strokeWidth={1.75} />
                  <span className="min-w-0 break-words">{savedLine}</span>
                </p>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {!undoGone && (
                    <button type="button" onClick={() => void undo()} disabled={undoing} data-testid="capture-undo" className={BTN_TEXT}>
                      {undoing ? "Undoing…" : "Undo"}
                    </button>
                  )}
                  <button type="button" onClick={finish} data-testid="capture-done" className={BTN_SECONDARY}>
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>

          {reading && <CaptureSkeleton />}

          {showCards && draft && (
            <ul className="m-0 flex list-none flex-col divide-y divide-border p-0" data-testid="capture-cards">
              {draft.cards.map((card) => {
                if (removed.has(card.key)) {
                  return (
                    <li key={card.key} className="p-5">
                      <p role="status" data-testid="card-removed" className="m-0 flex flex-wrap items-center gap-x-3 text-base text-ink-2">
                        <span>Card removed</span>
                        <span aria-hidden="true">·</span>
                        <button type="button" onClick={() => setRemoved(card.key, false)} className={BTN_TEXT}>
                          Put it back
                        </button>
                      </p>
                    </li>
                  )
                }
                return <li key={card.key}>{renderCard(card, active.indexOf(card) + 1, active.length)}</li>
              })}
            </ul>
          )}

          {inSavedPhase && draft && (
            <ul className="m-0 flex list-none flex-col divide-y divide-border p-0" data-testid="capture-saved-cards">
              {active
                .filter((c) => failed[c.key] === undefined)
                .map((c) =>
                  failedCards.length > 0 ? (
                    <li key={c.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3">
                      <Chip variant="arrived">Saved</Chip>
                      <span className="min-w-0 break-words text-base text-ink">{labels[c.key]}</span>
                    </li>
                  ) : null
                )}
              {failedCards.map((c) => (
                <li key={c.key}>{renderCard(c, active.indexOf(c) + 1, active.length)}</li>
              ))}
            </ul>
          )}
        </div>

        {showActions && (
          <CaptureActions
            count={active.length}
            blockedReason={blockedReason}
            saving={saving}
            onSave={save}
            onChangeSomething={changeSomething}
            onDiscard={discard}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
