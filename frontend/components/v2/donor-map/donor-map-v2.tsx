"use client"

/**
 * The Experience v2 donors map: the page around the Mapbox canvas (header, selected person, not-on-the-map
 * line, trip planner). What must stay true:
 * - `getDonorMapV2` and `planTripV2` (org-scoped on the server) are the only data sources; the one write
 *   path besides `AddPersonDialog` is the existing address backfill route.
 * - Addresses never reach the browser: only towns and map positions.
 * - Exactly one filled indigo button on the page: "Find people" until a trip with stops shows, then
 *   "Open in Google Maps".
 * - The stop list and Show me's list are the map's text alternative; the map box only gets a size.
 * - No AI model is called; the one Scout line is the donors list preview's.
 * - Show me keeps one list of people (`shown`); the dots, the legend counts, Show me's count and its list
 *   are all read from it. It never changes a trip, and a trip's stops always show (owner's decision).
 * - A fresh visit opens on everyone, on Plan a trip, with nothing in Show me: the remembered trip only fills
 *   the fields in. The trip is planned again, and the panel's tab and Show me restored, only when the visit
 *   is the way Back from a profile opened from this map with a trip on screen or Show me open.
 * - Coming back from a profile opened from this map (its "Back to map" link or the browser's Back, within
 *   half an hour) opens the map where it was left, zoom and all, with that person's card open again, and a
 *   trip planned again on the way back does not move it (`lib/donor-map/map-spot.ts`).
 * - From 1024px the map fits the window and the panel beside it is exactly as tall as the map column,
 *   scrolling its open tab inside itself, so the page never scrolls past the map. (Sticky cannot do this:
 *   the document scrolls, and the shell's overflow box around the page only grows.)
 */

import * as React from "react"
import dynamic from "next/dynamic"
import { Plus } from "lucide-react"
import { useTheme } from "next-themes"
import { toast } from "sonner"

import { getDonorMapV2, planTripV2 } from "@/app/actions/donor-map"
import { useNav } from "@/components/nav-context"
import { useQuickLog } from "@/components/touchpoints/quick-log"
import { DonorMapSkeleton } from "@/components/v2/donor-map/donor-map-skeleton"
import { GivingLegend } from "@/components/v2/donor-map/giving-legend"
import { MapUnavailable } from "@/components/v2/donor-map/map-unavailable"
import { NotOnMap } from "@/components/v2/donor-map/not-on-map"
import { PersonCard } from "@/components/v2/donor-map/person-card"
import { MapPanel } from "@/components/v2/donor-map/map-panel"
import { ShowMePanel } from "@/components/v2/donor-map/show-me-panel"
import { TripPanel, type TripStatus } from "@/components/v2/donor-map/trip-panel"
import { ViewToggle } from "@/components/v2/donor-map/view-toggle"
import type { MapCamera } from "@/components/v2/donor-map/map-canvas"
import { AddPersonDialog } from "@/components/v2/donors/add-person-dialog"
import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { BAND_COLOURS, DEFAULT_BREAKS, bandsKey, countByBand, parseBreaks, serialiseBreaks } from "@/lib/donor-map/bands"
import type { Breaks } from "@/lib/donor-map/bands"
import { retryResultLine } from "@/lib/donor-map/format"
import {
  EMPTY_SHOW_ME,
  PANEL_STATE_KEY,
  byNameOrder,
  hasAnything,
  parsePanelMemory,
  serialisePanelMemory,
  showMePeople,
  usableShowMe,
  type PanelTab,
  type ShowMeState,
} from "@/lib/donor-map/show-me"
import {
  DEFAULT_TRIP_STATE,
  TRIP_RETURN_KEY,
  TRIP_STATE_KEY,
  isRecentReturn,
  parseTripState,
  returnFlag,
  serialiseTripState,
  shouldReplan,
} from "@/lib/donor-map/trip-state"
import { MAP_SPOT_KEY, parseMapSpot, serialiseMapSpot } from "@/lib/donor-map/map-spot"
import type { DonorMapData, MapPerson, TripPlan, TripState } from "@/lib/donor-map/types"
import { peopleCount } from "@/lib/donors-list/format"

const MapCanvas = dynamic(() => import("./map-canvas").then((m) => m.MapCanvas), {
  ssr: false,
  loading: () => <div className="size-full animate-pulse bg-surface-2 motion-reduce:animate-none" />,
})

/** Shows the "map can't be shown" message if the map's code fails to load or it throws. */
class MapBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <MapUnavailable /> : this.props.children
  }
}

const STALE_AFTER_MS = 60_000
const MAX_BACKFILL_CALLS = 5
const CARD_OVER_MAP_QUERY = "(min-width: 768px)"
const NO_PEOPLE: readonly MapPerson[] = []

const COLUMN =
  "mx-auto flex w-full min-w-0 max-w-[1440px] flex-col gap-7 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"

function subscribeOverMap(onChange: () => void): () => void {
  const mq = window.matchMedia(CARD_OVER_MAP_QUERY)
  mq.addEventListener("change", onChange)
  return () => mq.removeEventListener("change", onChange)
}
const overMapNow = (): boolean => window.matchMedia(CARD_OVER_MAP_QUERY).matches
const overMapOnServer = (): boolean => false

const timeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone

/** Asks the existing backfill route to place addresses, up to five rounds. Returns how many were placed. */
async function backfillAddresses(): Promise<number> {
  let placed = 0
  try {
    for (let call = 0; call < MAX_BACKFILL_CALLS; call++) {
      const res = await fetch("/api/donors/geocode-backfill", { method: "POST", credentials: "include" })
      if (!res.ok) break
      const body: unknown = await res.json()
      if (typeof body !== "object" || body === null) break
      const { geocoded, hasMore } = body as { geocoded?: unknown; hasMore?: unknown }
      if (typeof geocoded === "number" && Number.isFinite(geocoded)) placed += geocoded
      if (hasMore !== true) break
    }
  } catch {
    // Ends quietly with what was placed so far.
  }
  return placed
}

/**
 * True the first time this browser session asks for this user: the quiet retry looks every unplaced
 * address up again, so it runs once a session. False when storage is unavailable (never on every visit).
 */
function claimQuietRetry(viewerId: string): boolean {
  const key = `vantage:v2:donor-map-placed:${viewerId}`
  try {
    if (window.sessionStorage.getItem(key) !== null) return false
    window.sessionStorage.setItem(key, "1")
    return true
  } catch {
    return false
  }
}

function readBreaks(viewerId: string): Breaks {
  try {
    return parseBreaks(window.localStorage.getItem(bandsKey(viewerId)))
  } catch {
    return DEFAULT_BREAKS
  }
}

function saveBreaks(viewerId: string, breaks: Breaks) {
  try {
    window.localStorage.setItem(bandsKey(viewerId), serialiseBreaks(breaks))
  } catch {
    // Not saved; the bands still apply for this visit.
  }
}

/** Below 1024px the trip panel is under the map: bring the map back into view when a stop is picked there. */
function revealMap(box: HTMLElement | null) {
  if (!box || window.matchMedia("(min-width: 1024px)").matches) return
  const r = box.getBoundingClientRect()
  if (r.top >= 0 && r.bottom <= window.innerHeight) return
  const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  box.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" })
}

function rememberTrip(fields: TripState) {
  try {
    window.sessionStorage.setItem(TRIP_STATE_KEY, serialiseTripState(fields))
  } catch {
    // Not remembered; nothing else depends on it.
  }
}

/** The panel's open tab and Show me's choices, for the way Back from a profile. */
function rememberPanel(tab: PanelTab, showMe: ShowMeState) {
  try {
    window.sessionStorage.setItem(PANEL_STATE_KEY, serialisePanelMemory({ tab, showMe }))
  } catch {
    // Not remembered; Back then opens on Plan a trip with nothing in Show me.
  }
}

export function DonorMapV2() {
  const quickLog = useQuickLog()
  const { activeView } = useNav()
  const { resolvedTheme } = useTheme()

  const [data, setData] = React.useState<DonorMapData | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [adding, setAdding] = React.useState(false)
  const [loadVersion, setLoadVersion] = React.useState(0)
  const [fields, setFields] = React.useState<TripState>(DEFAULT_TRIP_STATE)
  const [trip, setTrip] = React.useState<TripPlan | null>(null)
  const [status, setStatus] = React.useState<TripStatus>("idle")
  const [placing, setPlacing] = React.useState<"quiet" | "manual" | "done">("done")
  const [retryUsed, setRetryUsed] = React.useState(false)
  const [retryResult, setRetryResult] = React.useState<string | null>(null)
  const [breaks, setBreaks] = React.useState<Breaks>(DEFAULT_BREAKS)
  const [tab, setTab] = React.useState<PanelTab>("trip")
  const [showMe, setShowMe] = React.useState<ShowMeState>(EMPTY_SHOW_ME)
  const [fit, setFit] = React.useState<{ id: number; people: readonly MapPerson[] } | null>(null)
  const [closeIn, setCloseIn] = React.useState<{ id: number; personId: string } | null>(null)
  /** Where the map opens when it was left to open a profile (read once, on the first load). */
  const [startView, setStartView] = React.useState<MapCamera | null>(null)
  /** True while the trip on screen is the one planned again on the way back to that spot. */
  const [tripHeld, setTripHeld] = React.useState(false)
  /** Half-typed notes by person: kept when the card closes or someone else is picked, until the page goes. */
  const [drafts, setDrafts] = React.useState<ReadonlyMap<string, string>>(() => new Map())
  const forgetStartView = React.useCallback(() => setStartView(null), [])
  const changeDraft = React.useCallback((donorId: string, text: string) => {
    setDrafts((prev) => {
      const next = new Map(prev)
      if (text === "") next.delete(donorId)
      else next.set(donorId, text)
      return next
    })
  }, [])

  const requestId = React.useRef(0)
  const hasData = React.useRef(false)
  const loadedAt = React.useRef<number | null>(null)
  const restored = React.useRef(false)
  const quietStarted = React.useRef(false)
  const activeViewRef = React.useRef(activeView)
  const planId = React.useRef(0)
  const planning = React.useRef(false)
  /** The fields of the trip on screen: the text last planned, not half-typed text. */
  const planned = React.useRef<TripState | null>(null)
  /** The fields of the plan the user asked for that has not answered yet. */
  const inFlight = React.useRef<TripState | null>(null)
  const peopleRef = React.useRef<readonly MapPerson[]>(NO_PEOPLE)
  /** The remembered place, kept when Within or Giving at least change before any trip is planned. */
  const rememberedWhere = React.useRef("")
  const mapBoxRef = React.useRef<HTMLDivElement | null>(null)
  /** Reads the map's camera now; filled in by the map once it is there. */
  const cameraRef = React.useRef<(() => MapCamera | null) | null>(null)
  /** The plan run on the way back to a remembered spot: its trip must not move the map. */
  const restorePlanId = React.useRef<number | null>(null)

  const overMap = React.useSyncExternalStore(subscribeOverMap, overMapNow, overMapOnServer)

  // ── A trip ────────────────────────────────────────────────────────────────

  /** A quiet plan keeps the old trip and says nothing on failure; it gives way to one the user asked for. */
  const runPlan = React.useCallback(async (f: TripState, quiet: boolean) => {
    const where = f.where.trim()
    if (where === "") return
    if (quiet && planning.current) return
    const id = ++planId.current
    if (!quiet) {
      planning.current = true
      inFlight.current = { where, within: f.within, atLeast: f.atLeast }
      setStatus("planning")
    }
    let next: TripStatus = "error"
    try {
      const result = await planTripV2({ where, within: f.within, atLeast: f.atLeast, timeZone: timeZone() })
      if (id !== planId.current) return
      if (result.ok) {
        const used: TripState = { where, within: f.within, atLeast: f.atLeast }
        planned.current = used
        rememberedWhere.current = where
        setTrip(result.trip)
        setTripHeld(id === restorePlanId.current)
        rememberTrip(used)
        next = "idle"
      } else if (result.reason === "place_not_found" || result.reason === "limited") {
        next = result.reason
      }
    } catch {
      if (id !== planId.current) return
    }
    if (!quiet) {
      planning.current = false
      inFlight.current = null
      setStatus(next)
    } else if (next === "idle") {
      setStatus("idle")
    }
  }, [])

  const plan = React.useCallback((f: TripState) => void runPlan(f, false), [runPlan])

  function changeFields(next: TripState) {
    setFields(next)
    const own = planned.current
    // Only a place that was actually planned is remembered, never half-typed text.
    rememberTrip({ where: own?.where ?? rememberedWhere.current, within: next.within, atLeast: next.atLeast })
    if (next.where !== fields.where && status === "place_not_found") setStatus("idle")
    const changedChoice = next.within !== fields.within || next.atLeast !== fields.atLeast
    // A choice changed while a plan is still on its way plans again for the place being planned,
    // so the answer always matches what the two lists show.
    const base = planning.current ? inFlight.current : own
    if (changedChoice && base !== null) {
      void runPlan({ where: base.where, within: next.within, atLeast: next.atLeast }, false)
    }
  }

  const retryTrip = React.useCallback(() => {
    const own = planned.current
    void runPlan(own ?? fields, false)
  }, [runPlan, fields])

  // ── Loading ───────────────────────────────────────────────────────────────

  /** Resolves to false when the map could not be read (a newer request taking over counts as read). */
  const load = React.useCallback(
    async (silent: boolean): Promise<boolean> => {
      const id = ++requestId.current
      const quiet = silent && hasData.current
      try {
        const result = await getDonorMapV2({ timeZone: timeZone() })
        if (id !== requestId.current) return true
        if (!result.ok) {
          if (!quiet) setFailed(true)
          return false
        }
        const next = result.data
        peopleRef.current = next.people
        hasData.current = true
        loadedAt.current = Date.now()
        setSelectedId((prev) => (prev !== null && next.people.some((p) => p.id === prev) ? prev : null))
        setData(next)
        setFailed(false)
        setLoadVersion((v) => v + 1)
        if (!restored.current) {
          restored.current = true
          if (next.notOnMap.unplaced > 0 && claimQuietRetry(next.viewerId)) setPlacing("quiet")
          setBreaks(readBreaks(next.viewerId))
          let saved: TripState = DEFAULT_TRIP_STATE
          let back: string | null = null
          let panelRaw: string | null = null
          let spotRaw: string | null = null
          try {
            saved = parseTripState(window.sessionStorage.getItem(TRIP_STATE_KEY))
            back = window.sessionStorage.getItem(TRIP_RETURN_KEY)
            panelRaw = window.sessionStorage.getItem(PANEL_STATE_KEY)
            spotRaw = window.sessionStorage.getItem(MAP_SPOT_KEY)
            window.sessionStorage.removeItem(TRIP_RETURN_KEY)
            window.sessionStorage.removeItem(MAP_SPOT_KEY)
          } catch {
            // Storage can throw (private mode, blocked): start from the default.
          }
          rememberedWhere.current = saved.where
          setFields(saved)
          const now = Date.now()
          // The spot the map was left at to open a profile: the map opens there, with that card open.
          const spot = parseMapSpot(spotRaw, now)
          if (spot) {
            setStartView({ lng: spot.lng, lat: spot.lat, zoom: spot.zoom })
            const again = spot.selectedId
            if (again !== null && next.people.some((p) => p.id === again)) setSelectedId(again)
          }
          if (isRecentReturn(back, now)) {
            const panel = parsePanelMemory(panelRaw)
            setTab(panel.tab)
            setShowMe(panel.showMe)
          } else {
            // A fresh visit opens on Plan a trip with nothing in Show me, and forgets an older visit's panel
            // so a later Back cannot bring it back.
            rememberPanel("trip", EMPTY_SHOW_ME)
          }
          if (shouldReplan(back, saved, now)) {
            void runPlan(saved, false)
            // runPlan takes its id before its first await, so this is that plan's id.
            if (spot) restorePlanId.current = planId.current
          }
        } else if (quiet && planned.current !== null) {
          void runPlan(planned.current, true)
        }
        return true
      } catch {
        if (id !== requestId.current) return true
        if (!quiet) setFailed(true)
        return false
      }
    },
    [runPlan]
  )

  const reload = React.useCallback(() => load(true), [load])

  const retry = React.useCallback(() => {
    setFailed(false)
    void load(false)
  }, [load])

  React.useEffect(() => {
    void Promise.resolve().then(() => load(false))
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [load])

  // After a touchpoint is logged or undone.
  const seenVersion = React.useRef(quickLog.version)
  React.useEffect(() => {
    if (quickLog.version === seenVersion.current) return
    seenVersion.current = quickLog.version
    void reload()
  }, [quickLog.version, reload])

  // This view stays mounted but hidden while other dashboard views show, so coming back to it,
  // or to the tab, after a minute away reads the map again.
  React.useEffect(() => {
    activeViewRef.current = activeView
    if (activeView === "donor-map") staleCheck()

    function staleCheck() {
      const at = loadedAt.current
      if (at !== null && Date.now() - at > STALE_AFTER_MS) void reload()
    }
    function onVisible() {
      if (document.visibilityState === "visible" && activeViewRef.current === "donor-map") staleCheck()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [activeView, reload])

  // ── Placing addresses ─────────────────────────────────────────────────────

  // Once per browser session per user, quietly: the first load decides (it sets "quiet"), this runs it.
  React.useEffect(() => {
    if (placing !== "quiet" || quietStarted.current) return
    quietStarted.current = true
    void (async () => {
      await backfillAddresses()
      await load(true)
      setPlacing("done")
    })()
  }, [placing, load])

  async function placeAgain() {
    setRetryUsed(true)
    setPlacing("manual")
    const placed = await backfillAddresses()
    await load(true)
    setRetryResult(retryResultLine(placed))
    setPlacing("done")
  }

  async function added(person: { id: string; name: string }) {
    if (!(await load(true))) toast.error("Saved, but the map couldn't refresh. Reload the page to see it.")
    if (peopleRef.current.some((p) => p.id === person.id)) setSelectedId(person.id)
  }

  const select = React.useCallback((id: string | null) => {
    setSelectedId((prev) => (id === null || id === prev ? null : id))
  }, [])

  /**
   * A stop, or a person in Show me's list, picked in the panel: as `select`, and below 1024px the map is
   * brought back into view.
   */
  const selectStop = React.useCallback(
    (id: string | null) => {
      // Only when it selects someone new (pressing the selected stop again clears it).
      if (id !== null && id !== selectedId) revealMap(mapBoxRef.current)
      select(id)
    },
    [select, selectedId]
  )

  const changeBreaks = React.useCallback(
    (next: Breaks) => {
      setBreaks(next)
      if (data) saveBreaks(data.viewerId, next)
    },
    [data]
  )

  const changeTab = React.useCallback(
    (next: PanelTab) => {
      setTab(next)
      rememberPanel(next, showMe)
    },
    [showMe]
  )

  const changeShowMe = React.useCallback(
    (next: ShowMeState) => {
      setShowMe(next)
      rememberPanel(tab, next)
    },
    [tab]
  )

  const people = data?.people ?? NO_PEOPLE
  const byId = React.useMemo(() => new Map(people.map((p) => [p.id, p])), [people])

  // Show me: one list of the people kept, which the dots, the legend counts and the panel all read.
  const view = React.useMemo(() => {
    const usable = data
      ? usableShowMe(showMe, { stand: data.standKnown, owners: data.owners, meter: data.features.meter })
      : EMPTY_SHOW_ME
    const kept = showMePeople(people, usable, breaks)
    return {
      narrowed: kept !== null,
      list: kept ?? byNameOrder(people),
      set: kept === null ? null : new Set(kept.map((p) => p.id)),
    }
  }, [data, showMe, people, breaks])
  const bandCounts = React.useMemo(
    () => countByBand(view.list.map((p) => p.lifetimeGiving), breaks),
    [view, breaks]
  )

  // Someone the filters no longer keep is no longer selected (a trip's stops always stay).
  if (
    selectedId !== null &&
    view.set !== null &&
    !view.set.has(selectedId) &&
    !(trip?.stops.some((s) => s.id === selectedId) ?? false)
  ) {
    setSelectedId(null)
  }

  /** A person picked in Show me's list: as a stop, and the map goes in close to them ("where is this donor?"). */
  const selectFound = React.useCallback(
    (id: string | null) => {
      if (id !== null && id !== selectedId) setCloseIn((c) => ({ id: (c?.id ?? 0) + 1, personId: id }))
      selectStop(id)
    },
    [selectStop, selectedId]
  )

  const zoomToFit = React.useCallback(() => {
    setFit((f) => ({ id: (f?.id ?? 0) + 1, people: view.list }))
    revealMap(mapBoxRef.current)
  }, [view])

  // ── Not ready ─────────────────────────────────────────────────────────────

  if (data === null) {
    if (!failed) return <DonorMapSkeleton />
    return (
      <div data-testid="donor-map-v2" className={COLUMN}>
        <header className="flex flex-wrap items-end justify-between gap-4">
          <h1 className="m-0 text-[28px]/[36px] font-bold tracking-[-0.025em] text-ink md:text-[32px]/[40px]">Donors</h1>
          <ViewToggle current="map" />
        </header>
        <SectionError onRetry={retry} />
      </div>
    )
  }

  // ── The page ──────────────────────────────────────────────────────────────

  const selected = selectedId === null ? null : (byId.get(selectedId) ?? null)
  const canRetry = placing === "done" && data.notOnMap.unplaced > 0 && !retryUsed
  const fills = BAND_COLOURS[resolvedTheme === "dark" ? "dark" : "light"].fill
  const reloadKey = quickLog.version + loadVersion
  const card =
    selected === null ? null : (
      <PersonCard
        key={selected.id}
        person={selected}
        trip={trip}
        today={data.today}
        meterOn={data.features.meter}
        reloadKey={reloadKey}
        drafts={drafts}
        onDraft={changeDraft}
        onOpenProfile={(e) => {
          // Not for a profile opened in another tab: this map stays as it is, and what is kept would outlive
          // the visit.
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
          const now = Date.now()
          // Coming back opens the map where it is now, with this card open (see the header).
          const camera = cameraRef.current?.()
          try {
            if (camera) {
              window.sessionStorage.setItem(MAP_SPOT_KEY, serialiseMapSpot({ ...camera, selectedId: selected.id, at: now }))
            }
          } catch {
            // Coming back then opens on everyone, like a fresh visit.
          }
          // Coming Back from this profile also plans the trip on screen again and restores the panel.
          const worthKeeping = trip !== null || tab === "show" || hasAnything(showMe)
          if (!worthKeeping) return
          try {
            window.sessionStorage.setItem(TRIP_RETURN_KEY, returnFlag(now, trip !== null))
          } catch {
            // Back then opens on everyone, like a fresh visit.
          }
        }}
        onClose={() => setSelectedId(null)}
      />
    )

  return (
    <div data-testid="donor-map-v2" className={COLUMN}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[28px]/[36px] font-bold tracking-[-0.025em] text-ink md:text-[32px]/[40px]">Donors</h1>
          <p data-testid="map-count" className="m-0 text-ink-2 tabular-nums">
            {peopleCount(data.total)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ViewToggle current="map" />
          <button type="button" data-testid="map-add-person" onClick={() => setAdding(true)} className={BTN_SECONDARY}>
            <Plus aria-hidden="true" size={18} strokeWidth={1.75} />
            Add a person
          </button>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          <div
            ref={mapBoxRef}
            data-testid="map-box"
            className="relative h-[56vh] min-h-[360px] scroll-mt-4 overflow-hidden rounded-[20px] border border-border md:h-[min(72vh,760px)] md:min-h-[420px] lg:h-[min(calc(100svh-15rem),860px)] lg:min-h-[420px]"
          >
            {people.length === 0 ? (
              <div
                data-testid="map-empty"
                className="flex size-full flex-col items-center justify-center gap-3 bg-surface p-6 text-center"
              >
                <p className="m-0 font-semibold text-ink">No one is on the map yet.</p>
                <p className="m-0 text-ink-2">People appear here once they have an address.</p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {(canRetry || placing === "manual") && (
                    <button
                      type="button"
                      data-testid="map-empty-retry"
                      disabled={placing === "manual"}
                      onClick={() => void placeAgain()}
                      className={BTN_SECONDARY}
                    >
                      {placing === "manual" ? "Placing…" : "Try placing them again"}
                    </button>
                  )}
                  <button type="button" data-testid="map-empty-add" onClick={() => setAdding(true)} className={BTN_SECONDARY}>
                    Add a person
                  </button>
                </div>
              </div>
            ) : (
              <MapBoundary>
                <MapCanvas
                  people={people}
                  trip={trip}
                  selectedId={selectedId}
                  meterOn={data.features.meter}
                  active={activeView === "donor-map"}
                  breaks={breaks}
                  shown={view.set}
                  fit={fit}
                  closeIn={closeIn}
                  legend={<GivingLegend breaks={breaks} counts={bandCounts} fills={fills} onChange={changeBreaks} />}
                  onSelect={select}
                  startView={startView}
                  cameraRef={cameraRef}
                  holdTripFit={tripHeld}
                  onStarted={forgetStartView}
                />
              </MapBoundary>
            )}
            {overMap && card && (
              <div className="absolute bottom-10 left-4 z-10 max-h-[calc(100%-3.5rem)] w-[340px] max-w-[calc(100%-2rem)] overflow-y-auto">
                {card}
              </div>
            )}
          </div>
          {!overMap && card}
          <NotOnMap
            counts={data.notOnMap}
            placing={placing}
            canRetry={canRetry}
            showRetry={people.length > 0}
            result={retryResult}
            onRetry={() => void placeAgain()}
          />
        </div>
        <div className="min-w-0 lg:relative lg:self-stretch">
          <MapPanel
            tab={tab}
            onTabChange={changeTab}
            showMe={
              <ShowMePanel
                state={showMe}
                onChange={changeShowMe}
                shown={view.list}
                total={people.length}
                narrowed={view.narrowed}
                breaks={breaks}
                fills={fills}
                standKnown={data.standKnown}
                owners={data.owners}
                viewerId={data.viewerId}
                meterOn={data.features.meter}
                tripOn={trip !== null}
                selectedId={selectedId}
                onSelect={selectFound}
                onZoomToFit={zoomToFit}
              />
            }
            trip={
              <TripPanel
                fields={fields}
                onFieldsChange={changeFields}
                onPlan={plan}
                status={status}
                trip={trip}
                people={byId}
                today={data.today}
                meterOn={data.features.meter}
                selectedId={selectedId}
                onSelect={selectStop}
                onRetry={retryTrip}
              />
            }
          />
        </div>
      </div>

      <AddPersonDialog open={adding} onOpenChange={setAdding} onAdded={(person) => void added(person)} />
    </div>
  )
}
