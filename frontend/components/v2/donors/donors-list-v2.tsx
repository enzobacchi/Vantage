"use client"

import * as React from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { Plus } from "lucide-react"
import { toast } from "sonner"

import {
  getDonorsListV2,
  getDonorsPageV2,
  getGivenTotalsV2,
  getTagMembersV2,
  type DonorsListV2Data,
} from "@/app/actions/donors-list"
import { useAppShell } from "@/components/app-shell"
import { useChatOverlay } from "@/components/chat/chat-provider"
import { useNav } from "@/components/nav-context"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { useQuickLog } from "@/components/touchpoints/quick-log"
import { ColumnsPopover } from "@/components/v2/donor-lists/columns-popover"
import { ListBar } from "@/components/v2/donor-lists/list-bar"
import { useListManager } from "@/components/v2/donor-lists/list-manager"
import { ListsPicker, useLists } from "@/components/v2/donor-lists/lists-picker"
import { exportListFile } from "@/components/v2/donor-lists/export-list"
import { useColumnValues } from "@/components/v2/donor-lists/use-column-values"
import { useList } from "@/components/v2/donor-lists/use-list"
import { ViewToggle } from "@/components/v2/donor-map/view-toggle"
import { AddPersonDialog } from "@/components/v2/donors/add-person-dialog"
import { BulkBar } from "@/components/v2/donors/bulk-bar"
import { DonorPreview } from "@/components/v2/donors/donor-preview"
import { DonorsSkeleton } from "@/components/v2/donors/donors-skeleton"
import { DonorsTable } from "@/components/v2/donors/donors-table"
import { FieldsTagsSheet } from "@/components/v2/donors/fields-tags-sheet"
import { ShowMe } from "@/components/v2/donors/show-me"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import type { PageValues } from "@/lib/catalogue/cells"
import { pageParts, sameColumns } from "@/lib/catalogue/columns"
import type { ColumnId, PartId } from "@/lib/catalogue/parts"
import {
  barState,
  isChanged,
  listCount,
  liveChoice,
  peopleKey,
  shownColumns,
  sortFor,
  tableColumns,
  type ListMeta,
} from "@/lib/donor-lists/view"
import {
  askMakerLine,
  countLine,
  droppedLine,
  exportedToast,
  incompleteLine,
  leftToast,
  LIST_WORDS,
} from "@/lib/donor-lists/words"
import { canManageSetup, FIELDS_PARAM, SETUP_WORDS } from "@/lib/donor-setup/rules"
import { NO_METER } from "@/lib/meter-toggle/rules"
import { CHIP_LABEL, visibleChips } from "@/lib/donors-list/chips"
import { csvFileName, listFileName } from "@/lib/donors-list/csv"
import { isDonorId, meterText, peopleCount, showingLine } from "@/lib/donors-list/format"
import { DEFAULT_LIST_STATE, LIST_STATE_KEY, parseListState, serialiseListState } from "@/lib/donors-list/list-state"
import { runQuery } from "@/lib/donors-list/query"
import { suggestFilters } from "@/lib/donors-list/show-me"
import { defaultSortFor } from "@/lib/donors-list/sort"
import { STAND_LABEL, standOf, toStandContext } from "@/lib/donors-list/stand"
import type { FieldDef } from "@/lib/reports-v2/fields"
import type { Criteria, ReportListItem } from "@/lib/reports-v2/types"
import {
  NO_OWNER,
  type ChipKey,
  type FilterSuggestion,
  type ListChoice,
  type ListState,
  type SortKey,
  type Standing,
} from "@/lib/donors-list/types"

/**
 * The preview sits beside the list only where the whole table still fits next to it; below
 * this width the table takes the full width and the preview opens as a sheet.
 */
const BESIDE_QUERY = "(min-width: 1600px)"
const STALE_AFTER_MS = 60_000
const NO_STANDING: Standing = { firstGifts: {}, monthlyStopped: [], meters: null }
/** The suggestions that need the figures behind the labels. */
const NEEDS_STANDING: readonly ChipKey[] = ["first_this_month", "ready_or_close", "slipping"]
const EMPTY_TICKS: ReadonlySet<string> = new Set()

const COLUMN =
  "mx-auto flex w-full min-w-0 max-w-[1440px] flex-col gap-7 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"

function subscribeBeside(onChange: () => void): () => void {
  const mq = window.matchMedia(BESIDE_QUERY)
  mq.addEventListener("change", onChange)
  return () => mq.removeEventListener("change", onChange)
}
const besideNow = (): boolean => window.matchMedia(BESIDE_QUERY).matches
const besideOnServer = (): boolean => false

function ownerPillLabel(owner: string, data: DonorsListV2Data): string {
  if (owner === NO_OWNER) return "No one looks after"
  if (owner === data.viewerId) return "You look after"
  const first = data.owners.find((o) => o.userId === owner)?.name.trim().split(/\s+/)[0]
  return first ? `${first} looks after` : "Someone looks after"
}

/** True when both name the same list: the saved one by id, an unsaved one by being unsaved. */
function sameList(a: ListChoice | null, b: ListChoice | null): boolean {
  return a !== null && b !== null && a.id === b.id
}

/** No list chosen: the usual columns, none of them a field. */
const NO_FIELDS: readonly FieldDef[] = []

function ListLoading() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Loading people</span>
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <div key={i} className={`flex min-h-[68px] items-center gap-4 px-5 ${i > 0 ? "border-t border-border" : ""}`}>
          <div className="size-10 shrink-0 animate-pulse rounded-full bg-surface-2 motion-reduce:animate-none" />
          <div className="h-5 w-48 max-w-full animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none" />
        </div>
      ))}
    </div>
  )
}

/** The Experience v2 donors list. */
export function DonorsListV2() {
  const quickLog = useQuickLog()
  const { activeView, selectedDonorId, clearSelectedDonor } = useNav()
  const { openWithMessage } = useChatOverlay()
  const { role } = useAppShell()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const [data, setData] = React.useState<DonorsListV2Data | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [state, setState] = React.useState<ListState>(DEFAULT_LIST_STATE)
  const [listVersion, setListVersion] = React.useState(0)
  const [tagMembers, setTagMembers] = React.useState<{ tagId: string; ids: Set<string> } | null>(null)
  const [given, setGiven] = React.useState<Record<string, number>>({})
  /** Everyone's Given this year, read only when the list is sorted by it; null until then. */
  const [givenAll, setGivenAll] = React.useState<Record<string, number> | null>(null)
  const [ticked, setTicked] = React.useState<ReadonlySet<string>>(EMPTY_TICKS)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [adding, setAdding] = React.useState(false)
  const [setup, setSetup] = React.useState(false)
  /** The name of the list just picked, shown until the list itself is read. */
  const [pickedName, setPickedName] = React.useState<{ id: string; title: string } | null>(null)
  const lists = useLists()

  const requestId = React.useRef(0)
  const hasData = React.useRef(false)
  const restored = React.useRef(false)
  const loadedAt = React.useRef<number | null>(null)
  const givenEpoch = React.useRef(0)
  const givenInflight = React.useRef(new Set<string>())
  const givenFailed = React.useRef(new Set<string>())
  /** Ids whose figure was read since the last list load; older figures stay on screen until replaced. */
  const givenFresh = React.useRef(new Set<string>())
  const listBox = React.useRef<HTMLDivElement>(null)
  const activeViewRef = React.useRef(activeView)

  const wide = React.useSyncExternalStore(subscribeBeside, besideNow, besideOnServer)
  const deferredQ = React.useDeferredValue(state.q)

  // ── Loading ───────────────────────────────────────────────────────────────

  /** Resolves to false when the list could not be read (a newer request taking over counts as read). */
  const load = React.useCallback(async (silent: boolean): Promise<boolean> => {
    const id = ++requestId.current
    // With nothing on screen yet there is nothing to keep: show the failure.
    const quiet = silent && hasData.current
    try {
      const result = await getDonorsListV2({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      if (id !== requestId.current) return true
      if (!result.ok) {
        if (!quiet) setFailed(true)
        return false
      }
      const next = result.data
      if (!restored.current) {
        restored.current = true
        try {
          setState(parseListState(window.sessionStorage.getItem(LIST_STATE_KEY), visibleChips({ meter: next.features.meter })))
        } catch {
          // Storage can throw (private mode, blocked): start from the default.
        }
      }
      hasData.current = true
      loadedAt.current = Date.now()
      givenEpoch.current++
      givenInflight.current.clear()
      givenFailed.current.clear()
      givenFresh.current.clear()
      setGivenAll(null)
      setSelectedId((prev) => (prev !== null && next.rows.some((r) => r.id === prev) ? prev : null))
      setData(next)
      setFailed(false)
      setListVersion((v) => v + 1)
      return true
    } catch {
      if (id !== requestId.current) return true
      if (!quiet) setFailed(true)
      return false
    }
  }, [])

  /** After a save: the change is in, so say so if the list on screen could not be brought up to date. */
  const reloadAfterSave = React.useCallback(async () => {
    if (!(await load(true))) toast.error("Saved, but the list couldn't refresh. Reload the page to see it.")
  }, [load])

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
  // or to the tab, after a minute away reads the list again.
  React.useEffect(() => {
    activeViewRef.current = activeView
    if (activeView === "donor-crm") staleCheck()

    function staleCheck() {
      const at = loadedAt.current
      if (at !== null && Date.now() - at > STALE_AFTER_MS) void reload()
    }
    function onVisible() {
      if (document.visibilityState === "visible" && activeViewRef.current === "donor-crm") staleCheck()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [activeView, reload])

  // Remember words, suggestion, sort and page for the tab. Only once the first data (and the
  // remembered state) is in, so the default never overwrites what was saved.
  const loaded = data !== null
  React.useEffect(() => {
    if (!loaded) return
    try {
      window.sessionStorage.setItem(LIST_STATE_KEY, serialiseListState(state))
    } catch {
      // Not remembered; nothing else depends on it.
    }
  }, [state, loaded])

  // ── A person opened from another screen ───────────────────────────────────

  React.useEffect(() => {
    if (selectedDonorId) {
      if (isDonorId(selectedDonorId)) void Promise.resolve().then(() => setSelectedId(selectedDonorId))
      clearSelectedDonor()
    }
  }, [selectedDonorId, clearSelectedDonor])

  // Handle /donors/[id] redirect: URL has donorId param → select the person and clear the param
  const donorIdFromUrl = searchParams.get("donorId")
  React.useEffect(() => {
    if (donorIdFromUrl && pathname === "/dashboard") {
      // Only a real id is selected (it ends up in the Open profile link); the address is cleaned either way.
      if (isDonorId(donorIdFromUrl)) void Promise.resolve().then(() => setSelectedId(donorIdFromUrl))
      const params = new URLSearchParams(searchParams.toString())
      params.delete("donorId")
      const q = params.toString()
      // Straight to the history, not router.replace: asked for in the same moment the page
      // arrives, the router dropped it about one time in three and the donor stayed in the address.
      // Two things this relies on (e2e/shell-navigation covers both):
      // - `null`, not `window.history.state`: Next passes its own state straight through
      //   without telling the router, and useSearchParams would keep the donor.
      // - this view mounts after the first render (NavProvider starts on "dashboard"), so
      //   Next has already patched replaceState. Mounted in the first render, it would not have.
      window.history.replaceState(null, "", q ? `/dashboard?${q}` : "/dashboard?view=donor-crm")
    }
  }, [donorIdFromUrl, pathname, searchParams])

  // "?fields=1" (the old Settings address lands here): open the sheet once and take the word out.
  const fieldsAsked = searchParams.has(FIELDS_PARAM)
  const onScreen = activeView === "donor-crm"
  React.useEffect(() => {
    if (!fieldsAsked || !onScreen || pathname !== "/dashboard") return
    const params = new URLSearchParams(window.location.search)
    if (!params.has(FIELDS_PARAM)) return
    params.delete(FIELDS_PARAM)
    const rest = params.toString()
    window.history.replaceState(null, "", `/dashboard${rest ? `?${rest}` : ""}`)
    void Promise.resolve().then(() => {
      setSelectedId(null)
      setSetup(true)
    })
  }, [fieldsAsked, onScreen, pathname])

  // Leaving Donors puts the sheet away for good.
  React.useEffect(() => {
    if (!onScreen) void Promise.resolve().then(() => setSetup(false))
  }, [onScreen])

  // ── What shows ────────────────────────────────────────────────────────────

  const standingOk = data?.standing.ok ?? true
  const meterOn = data?.features.meter ?? false
  // The chosen list, read with every reload of the people. Nothing is asked for with no list chosen.
  const storedChoice = state.list
  const listHook = useList({
    choice: storedChoice,
    listVersion,
    enabled: data !== null,
    onGone: (gone) => {
      setState((s) => (sameList(s.list, gone) ? { ...s, list: null, page: 0 } : s))
      toast(LIST_WORDS.gone)
    },
    onFailed: (lost) => {
      // A list never saved, or unsaved changes, exist only on this screen: when their people
      // cannot be read, the message offers the way back (which reads them again).
      const was = state
      const unsaved =
        sameList(was.list, lost) && was.list !== null && (was.list.id === null || was.list.criteria !== null || was.list.columns !== null)
      setState((s) => (sameList(s.list, lost) ? { ...s, list: null, page: 0 } : s))
      if (!unsaved) {
        toast.error(LIST_WORDS.loadError)
        return
      }
      toast.error(LIST_WORDS.loadError, {
        duration: 10_000,
        action: {
          label: LIST_WORDS.goBack,
          onClick: () => {
            setTicked(EMPTY_TICKS)
            setState(was)
          },
        },
      })
    },
  })
  const listView = listHook.view
  const listMeta = listView.status === "ready" || listView.status === "attention" ? listView.meta : null
  const listMembers = listView.status === "ready" ? listView.members : null
  // The organisation's own fields, only with a list chosen: read with a saved list (`openListV2`),
  // else with the lists picker (`getListsV2`). Null until one of them is in.
  const home = lists.data.status === "ready" ? lists.data.home : null
  const viewFields = listView.status === "ready" || listView.status === "attention" ? listView.fields : null
  const fields: readonly FieldDef[] | null = storedChoice === null ? null : (viewFields ?? home?.fields ?? null)
  const knownFields = fields ?? NO_FIELDS
  const canManageFields = home?.canManageFields ?? canManageSetup(role)
  // A column remembered for a field deleted since is dropped here, so it is never drawn, compared
  // with the stored list, saved or asked for.
  const choice = React.useMemo(() => liveChoice(storedChoice, fields), [storedChoice, fields])
  // A list never saved, restored with the tab, has no other way to the fields: read them once.
  const unsavedChosen = storedChoice !== null && storedChoice.id === null
  const listsStatus = lists.data.status
  const refreshLists = lists.refresh
  React.useEffect(() => {
    if (unsavedChosen && listsStatus === "idle") void Promise.resolve().then(refreshLists)
  }, [unsavedChosen, listsStatus, refreshLists])
  // The usual columns with no list chosen, else the list's (lib/catalogue), with the figures
  // fetched for the rows on screen.
  // Biggest givers also shows the figure it ranks by.
  const columns = React.useMemo(
    () => tableColumns(shownColumns(choice, listMeta, { meter: meterOn }, knownFields), state.chip, choice !== null),
    [choice, listMeta, meterOn, knownFields, state.chip]
  )
  // A sort needs its column on screen: without it the list is A to Z.
  const sort: SortKey = sortFor(state.sort, columns)
  const sortsByGiven = sort === "given_desc" || sort === "given_asc"
  const showsGiven = columns.includes("given_this_year")
  // The other fetched columns (only a list can choose them, so nothing is asked for without one).
  const extraParts = React.useMemo(
    () => pageParts(columns, knownFields).filter((id) => id !== "given_this_year"),
    [columns, knownFields]
  )
  // When the organisation chooses who has a meter: the people switched on (null = everyone has one).
  const meterChoice = data?.meterChoice ?? null
  const tracked = React.useMemo(
    () => (meterChoice?.mode === "chosen" ? new Set(meterChoice.trackedIds) : null),
    [meterChoice]
  )
  const standing = data && data.standing.ok ? data.standing.data : NO_STANDING
  const ctx = React.useMemo(() => (data ? toStandContext(data.today, standing) : null), [data, standing])

  // What is on, after the two fall-backs: a suggestion whose figures did not load, and a tag
  // that is no longer in the organisation.
  const chip: ChipKey = !standingOk && NEEDS_STANDING.includes(state.chip) ? "everyone" : state.chip
  const tagId = state.tagId !== null && data?.tags.some((t) => t.id === state.tagId) ? state.tagId : null
  const owner =
    state.owner !== null && (state.owner === NO_OWNER || data?.owners.some((o) => o.userId === state.owner))
      ? state.owner
      : null
  const members = tagId !== null && tagMembers?.tagId === tagId ? tagMembers.ids : null
  const loadingTag = tagId !== null && members === null

  const result = React.useMemo(
    () =>
      data && ctx
        ? runQuery(data.rows, { ...state, sort, chip, tagId, owner, q: deferredQ }, ctx, members, listMembers, givenAll)
        : null,
    [data, ctx, state, sort, chip, tagId, owner, deferredQ, members, listMembers, givenAll]
  )

  // The list's count is the people of it that are on this page's index. When the list holds
  // someone the index does not (added since it was read), the people are read again, once per list.
  const rowsLoaded = data?.rows
  const onList = React.useMemo(
    () => (listMembers !== null && rowsLoaded ? listCount(listMembers, rowsLoaded) : null),
    [listMembers, rowsLoaded]
  )
  const caughtUpFor = React.useRef<string | null>(null)
  const choiceId = peopleKey(choice)
  const behind = onList !== null && onList.unknown > 0
  React.useEffect(() => {
    if (choiceId === null) {
      caughtUpFor.current = null
      return
    }
    if (!behind || caughtUpFor.current === choiceId) return
    caughtUpFor.current = choiceId
    void reload()
  }, [choiceId, behind, reload])

  // Keep the remembered page equal to the one shown (it clamps when the list gets shorter).
  const shownPage = result?.page
  React.useEffect(() => {
    if (shownPage === undefined || loadingTag || shownPage === state.page) return
    void Promise.resolve().then(() => setState((s) => (s.page === shownPage ? s : { ...s, page: shownPage })))
  }, [shownPage, loadingTag, state.page])

  // People of the chosen tag, read again with every list reload.
  const tagMembersRef = React.useRef(tagMembers)
  React.useEffect(() => {
    tagMembersRef.current = tagMembers
  }, [tagMembers])
  React.useEffect(() => {
    if (tagId === null) return
    let stale = false
    void (async () => {
      let outcome: "ok" | "not_found" | "error" = "error"
      let ids: string[] = []
      try {
        const res = await getTagMembersV2({ tagId })
        if (res.ok) {
          outcome = "ok"
          ids = res.donorIds
        } else if (res.reason === "not_found") {
          outcome = "not_found"
        }
      } catch {
        outcome = "error"
      }
      if (stale) return
      if (outcome === "ok") {
        setTagMembers({ tagId, ids: new Set(ids) })
        return
      }
      // A passing error on a later reload: keep the people already listed for this tag.
      if (outcome === "error" && tagMembersRef.current?.tagId === tagId) return
      setState((s) => (s.tagId === tagId ? { ...s, tagId: null, page: 0 } : s))
      if (outcome === "not_found") toast("That tag is no longer here.")
      else toast.error("Couldn't load that tag. Try again.")
    })()
    return () => {
      stale = true
    }
  }, [tagId, listVersion])

  // Given this year, for the people on screen.
  const pageRows = result?.rows
  const pageIds = React.useMemo(() => (pageRows ? pageRows.map((r) => r.id) : null), [pageRows])
  const extra = useColumnValues({ rowIds: pageIds, parts: extraParts, version: listVersion })
  const values = React.useMemo<PageValues>(() => ({ ...extra, given_this_year: given }), [extra, given])
  React.useEffect(() => {
    if (!pageRows || !showsGiven) return
    const missing = pageRows
      .map((r) => r.id)
      .filter((id) => !givenFresh.current.has(id) && !givenFailed.current.has(id) && !givenInflight.current.has(id))
    if (missing.length === 0) return
    const epoch = givenEpoch.current
    for (const id of missing) givenInflight.current.add(id)
    void (async () => {
      let figures: Record<string, number> | null = null
      try {
        const res = await getDonorsPageV2({ ids: missing, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
        if (res.ok) figures = res.givenThisYear
      } catch {
        figures = null
      }
      if (epoch !== givenEpoch.current) return
      for (const id of missing) givenInflight.current.delete(id)
      if (figures === null) {
        // Leave the bars, and do not ask again until the next reload.
        for (const id of missing) givenFailed.current.add(id)
        return
      }
      const got = figures
      for (const id of missing) givenFresh.current.add(id)
      setGiven((prev) => ({ ...prev, ...got }))
    })()
  }, [pageRows, showsGiven])

  // Sorting by Given this year needs everyone's total, not only this page's: read once, when first asked for.
  const dataLoaded = data !== null
  React.useEffect(() => {
    if (!sortsByGiven || givenAll !== null || !dataLoaded) return
    let stale = false
    void (async () => {
      let totals: Record<string, number> | null = null
      try {
        const res = await getGivenTotalsV2({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
        if (res.ok) totals = res.givenThisYear
      } catch {
        totals = null
      }
      if (stale) return
      if (totals === null) {
        toast.error("Couldn't sort by Given this year. Try again.")
        setState((s) => (s.sort === "given_desc" || s.sort === "given_asc" ? { ...s, sort: "last_gift_desc", page: 0 } : s))
        return
      }
      setGivenAll(totals)
    })()
    return () => {
      stale = true
    }
    // `listVersion` changes when the list reloads: a read in flight is dropped and a fresh one starts.
  }, [sortsByGiven, givenAll, dataLoaded, listVersion])

  // ── Changes ───────────────────────────────────────────────────────────────

  /** Any change to what is listed starts a fresh page and drops the ticks. */
  const change = React.useCallback((patch: Partial<ListState>) => {
    setState((s) => ({ ...s, page: 0, ...patch }))
    setTicked(EMPTY_TICKS)
  }, [])

  function pickChip(key: ChipKey) {
    const next = chip === key ? "everyone" : key
    change({ chip: next, sort: defaultSortFor(next) })
  }

  function pickFilter(s: FilterSuggestion) {
    if (s.kind === "tag") change({ tagId: state.tagId === s.tagId ? null : s.tagId, ...(state.tagId === s.tagId ? {} : { q: "" }) })
    else change({ owner: owner === s.owner ? null : s.owner, ...(owner === s.owner ? {} : { q: "" }) })
  }

  /**
   * Leaving a list that was never saved, or changes that were not: nothing is asked. A message
   * says so for ten seconds, and Go back puts the list, its words, sort and page where they were.
   */
  function sayLeft() {
    if (choice === null || !isChanged(choice, listMeta)) return
    const was = state
    const name = listMeta?.item.title ?? LIST_WORDS.newListName
    toast(leftToast(name), {
      duration: 10_000,
      action: {
        label: LIST_WORDS.goBack,
        onClick: () => {
          setTicked(EMPTY_TICKS)
          setState(was)
        },
      },
    })
  }

  /** A list replaces the suggestion and the tag, and starts whole: no words, no owner, and no person picked earlier left showing beside it. */
  function openList(list: ListChoice) {
    setSelectedId(null)
    change({ list, chip: "everyone", tagId: null, owner: null, q: "", sort: defaultSortFor("everyone") })
  }

  function pickList(item: ReportListItem) {
    setPickedName({ id: item.id, title: item.title })
    if (choice?.id === item.id && choice.criteria === null && choice.columns === null) return
    sayLeft()
    openList({ id: item.id, criteria: null, columns: null })
  }

  function showEveryone() {
    sayLeft()
    setSelectedId(null)
    change({ list: null, q: "", owner: null })
  }

  // ── The list's file ───────────────────────────────────────────────────────

  const [exporting, setExporting] = React.useState(false)
  /** The guard itself: two presses in one tick both see the state as it was. */
  const exportingNow = React.useRef(false)

  /**
   * One file for these people with today's columns and then the list's. Where they stand, Meter
   * and Owner are written from what this page already holds; the rest is fetched. `whole` is the
   * whole list (named after it; no count is stated when it may be incomplete).
   */
  async function exportPeople(ids: readonly string[], whole: boolean) {
    if (!data || !ctx || exportingNow.current) return
    exportingNow.current = true
    const byId = new Map(data.rows.map((row) => [row.id, row]))
    const meters = standing.meters
    const local: Partial<Record<PartId, (donorId: string) => string>> = {
      stand: (id) => {
        const row = byId.get(id)
        return row && standingOk ? STAND_LABEL[standOf(row, ctx)] : ""
      },
      meter: (id) => {
        if (!standingOk || meters === null) return ""
        if (tracked !== null && !tracked.has(id)) return NO_METER
        return Object.hasOwn(meters, id) ? meterText(meters[id]) : ""
      },
      // The full name: "You" means nothing in a file someone else opens.
      owner: (id) => {
        const assignedTo = byId.get(id)?.assignedTo ?? null
        return assignedTo === null ? "" : (data.owners.find((o) => o.userId === assignedTo)?.name ?? "")
      },
    }
    setExporting(true)
    let written: number | null = null
    try {
      written = await exportListFile({
        ids,
        columns,
        fileName: whole ? listFileName(listName ?? "", data.today) : csvFileName(data.today),
        local,
      })
    } catch {
      written = null
    } finally {
      exportingNow.current = false
      setExporting(false)
    }
    if (written === null) toast.error(LIST_WORDS.exportError)
    else toast(whole && listIncomplete ? LIST_WORDS.exportedNoCount : exportedToast(written))
  }

  /** Everyone on the list, in the order the table lists them, whatever words are typed. */
  function exportWholeList() {
    if (!data || !ctx || listMembers === null) return
    const everyone = runQuery(
      data.rows,
      { ...state, sort, chip: "everyone", tagId: null, owner: null, q: "", page: 0 },
      ctx,
      null,
      listMembers,
      givenAll
    ).matching
    void exportPeople(
      everyone.map((row) => row.id),
      true
    )
  }

  const manager = useListManager({
    choice,
    meta: listMeta,
    ready: listView.status === "ready",
    columns,
    lists,
    seed: { tagId: choice === null ? tagId : null, owner: choice === null ? owner : null },
    onStart: (criteria: Criteria) => {
      sayLeft()
      openList({ id: null, criteria, columns: null })
    },
    onPeople: (next: ListChoice) => change({ list: next }),
    onSaved: (next: ListChoice, meta: ListMeta) => {
      listHook.adopt(next, meta)
      setPickedName(next.id === null ? null : { id: next.id, title: meta.item.title })
      setState((s) => ({ ...s, list: next }))
    },
    onRenamed: (meta: ListMeta) => {
      if (choice !== null) listHook.adopt(choice, meta)
      setPickedName({ id: meta.item.id, title: meta.item.title })
    },
    onShared: listHook.refresh,
    onDeleted: () => {
      setSelectedId(null)
      change({ list: null, q: "", owner: null })
    },
    onGone: () => {
      setSelectedId(null)
      setState((s) => ({ ...s, list: null, page: 0 }))
      toast(LIST_WORDS.gone)
    },
    onExport: listView.status === "ready" && (onList?.count ?? 0) > 0 && !exporting ? exportWholeList : null,
  })

  /** The table changes at once; the page and the ticks stay. Back on the stored columns is no change. */
  function setColumns(next: ColumnId[]) {
    setState((s) => {
      if (s.list === null) return s
      const stored = s.list.id !== null && listMeta !== null && sameColumns(next, listMeta.columns)
      return { ...s, list: { ...s.list, columns: stored ? null : next } }
    })
  }

  function openSetup() {
    if (!wide) setSelectedId(null)
    setSetup(true)
  }

  function goToPage(page: number) {
    change({ page })
    requestAnimationFrame(() => listBox.current?.scrollIntoView({ block: "nearest" }))
  }

  function sortBy(sort: SortKey) {
    change({ sort })
  }

  function tick(id: string, on: boolean) {
    setTicked((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  function tickAll(on: boolean) {
    setTicked(on && result ? new Set(result.rows.map((r) => r.id)) : EMPTY_TICKS)
  }

  async function added(person: { id: string; name: string }) {
    await reloadAfterSave()
    setSelectedId(person.id)
  }

  // ── Not ready ─────────────────────────────────────────────────────────────

  if (data === null || result === null || ctx === null) {
    if (!failed) return <DonorsSkeleton />
    return (
      <div data-testid="donors-v2" className="mx-auto flex w-full max-w-[1440px] flex-col items-center gap-4 px-4 py-16 text-center text-ink md:px-10">
        <ViewToggle current="list" />
        <p className="m-0 text-lg">Couldn&apos;t load this.</p>
        <button type="button" onClick={retry} className={BTN_SECONDARY}>
          Try again
        </button>
      </div>
    )
  }

  // ── The page ──────────────────────────────────────────────────────────────

  const chips = visibleChips({ meter: data.features.meter }).map((key) => ({
    key,
    label: CHIP_LABEL[key],
    on: chip === key,
    disabled: !standingOk && NEEDS_STANDING.includes(key),
  }))

  const filters: Array<{ suggestion: FilterSuggestion; on: boolean }> = []
  if (choice === null && tagId !== null) {
    const tag = data.tags.find((t) => t.id === tagId)
    if (tag) filters.push({ suggestion: { kind: "tag", tagId, label: `Tagged ${tag.name}` }, on: true })
  }
  if (owner !== null) {
    filters.push({ suggestion: { kind: "owner", owner, label: ownerPillLabel(owner, data) }, on: true })
  }
  for (const s of suggestFilters(state.q, data.tags, data.owners, data.viewerId)) {
    // With a list chosen there is one way of narrowing by kind: the list. Owners are still offered.
    if (choice !== null && s.kind === "tag") continue
    const already = s.kind === "tag" ? s.tagId === tagId : s.owner === owner
    if (!already) filters.push({ suggestion: s, on: false })
  }

  // The chosen list: its name, its line, and what the header and the foot of the table may state.
  const listName =
    choice === null
      ? null
      : (listMeta?.item.title ??
        (choice.id !== null && pickedName?.id === choice.id ? pickedName.title : null) ??
        (choice.id === null ? LIST_WORDS.newListName : null))
  const listReady = listView.status === "ready"
  const listIncomplete = listView.status === "ready" && listView.incomplete
  const listPeople = onList?.count ?? 0
  const listNotes: string[] = []
  if (listIncomplete && listPeople > 0) listNotes.push(incompleteLine)
  if (choice !== null && choice.columns === null && listMeta !== null && listMeta.droppedColumns > 0) {
    listNotes.push(droppedLine(listMeta.droppedColumns))
  }
  const listBar =
    choice === null ? null : (
      <ListBar
        name={listName ?? LIST_WORDS.button}
        line={barState(choice, listMeta).line}
        notes={listNotes}
        onShowEveryone={showEveryone}
      >
        {listReady && fields !== null && (
          <ColumnsPopover
            columns={columns}
            meter={meterOn}
            fields={fields}
            canManageFields={canManageFields}
            onOpenFieldsTags={openSetup}
            onChange={setColumns}
          />
        )}
        {manager.controls}
      </ListBar>
    )

  // A list whose people are not known (still loading, or it needs attention) previews no one.
  const listUnread = choice !== null && listMembers === null
  const effectiveId = listUnread ? null : (selectedId ?? (wide ? (result.rows[0]?.id ?? null) : null))
  const selectedRow = effectiveId === null ? null : (data.rows.find((r) => r.id === effectiveId) ?? null)
  const standLabel = selectedRow && standingOk ? STAND_LABEL[standOf(selectedRow, ctx)] : null
  const reloadKey = listVersion + quickLog.version
  const typed = state.q.trim()
  const tickedRows = result.rows.filter((r) => ticked.has(r.id))

  const preview =
    effectiveId === null ? null : (
      <DonorPreview
        donorId={effectiveId}
        row={selectedRow}
        standLabel={standLabel}
        meterOn={meterOn}
        noMeter={tracked !== null && effectiveId !== null && !tracked.has(effectiveId)}
        canLog={data.features.quickLog}
        framed={wide}
        reloadKey={reloadKey}
      />
    )

  let listBody: React.ReactNode
  if (data.rows.length === 0) {
    listBody = (
      <div data-testid="donors-empty" className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <p className="m-0 text-lg font-semibold">No one here yet.</p>
        <p className="m-0 max-w-[44ch] text-ink-2">Add a person, or connect QuickBooks and they arrive on their own.</p>
        <button type="button" onClick={() => setAdding(true)} className={BTN_SECONDARY}>
          <Plus aria-hidden="true" size={18} strokeWidth={1.75} />
          Add a person
        </button>
      </div>
    )
  } else if (loadingTag || listView.status === "loading") {
    listBody = <ListLoading />
  } else if (listView.status === "attention") {
    listBody = (
      <div data-testid="list-attention" className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <p className="m-0 text-lg font-semibold">{LIST_WORDS.attentionTitle}</p>
        <p className="m-0 max-w-[44ch] text-ink-2">
          {LIST_WORDS.attentionBody}
          {listView.meta === null || listView.meta.item.canManage ? "" : ` ${askMakerLine(listView.meta.item)}`}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {manager.changeWho !== null && (
            <button type="button" data-testid="list-change-who" onClick={manager.changeWho} className={BTN_SECONDARY}>
              {LIST_WORDS.changeWho}
            </button>
          )}
          <button type="button" onClick={showEveryone} className={manager.changeWho !== null ? BTN_TEXT : BTN_SECONDARY}>
            {LIST_WORDS.showEveryone}
          </button>
        </div>
      </div>
    )
  } else if (choice !== null && listPeople === 0) {
    listBody = (
      <div data-testid="list-empty" className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        {listIncomplete ? (
          // Not everyone was read, so "no one" cannot be claimed.
          <p className="m-0 max-w-[44ch] text-ink-2">{incompleteLine}</p>
        ) : (
          <>
            <p className="m-0 text-lg font-semibold">{LIST_WORDS.emptyTitle}</p>
            <p className="m-0 max-w-[44ch] text-ink-2">{LIST_WORDS.emptyBody}</p>
          </>
        )}
        <div className="flex flex-wrap items-center justify-center gap-3">
          {manager.changeWho !== null && (choice.id === null || listMeta?.item.canManage) && (
            <button type="button" data-testid="list-change-who" onClick={manager.changeWho} className={BTN_SECONDARY}>
              {LIST_WORDS.changeWho}
            </button>
          )}
          <button type="button" onClick={showEveryone} className={BTN_TEXT}>
            {LIST_WORDS.showEveryone}
          </button>
        </div>
      </div>
    )
  } else if (choice !== null && result.total === 0) {
    listBody = (
      <div data-testid="list-no-match" className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <p className="m-0 text-lg font-semibold">{LIST_WORDS.noMatchTitle}</p>
        <button type="button" onClick={() => change({ q: "", owner: null })} className={BTN_SECONDARY}>
          {LIST_WORDS.showWholeList}
        </button>
      </div>
    )
  } else if (result.total === 0) {
    listBody = (
      <div data-testid="donors-empty" className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <p className="m-0 text-lg font-semibold">No one here matches that.</p>
        <p className="m-0 max-w-[44ch] text-ink-2">Try a shorter name, or pick one of the suggestions above.</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => {
              setState({ ...DEFAULT_LIST_STATE })
              setTicked(EMPTY_TICKS)
            }}
            className={BTN_SECONDARY}
          >
            Show everyone
          </button>
          {typed !== "" && (
            <button type="button" onClick={() => openWithMessage(typed)} className={BTN_TEXT}>
              Ask Scout: “{typed}”
            </button>
          )}
        </div>
      </div>
    )
  } else {
    listBody = (
      <>
        <DonorsTable
          rows={result.rows}
          ctx={ctx}
          standingOk={standingOk}
          columns={columns}
          fields={knownFields}
          values={values}
          tracked={tracked}
          owners={data.owners}
          viewerId={data.viewerId}
          today={data.today}
          sort={sort}
          onSort={sortBy}
          sortBusy={sortsByGiven && givenAll === null}
          selectedId={effectiveId}
          onSelect={setSelectedId}
          ticked={ticked}
          onTick={tick}
          onTickAll={tickAll}
        />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3.5 text-ink-2 tabular-nums">
          <p data-testid="showing-line" aria-live="polite" className="m-0">
            {showingLine({
              from: result.from,
              to: result.to,
              total: result.total,
              orgTotal: choice === null ? data.rows.length : listPeople,
              incomplete: listIncomplete,
            })}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="page-prev"
              disabled={result.page <= 0}
              onClick={() => goToPage(result.page - 1)}
              className={BTN_SECONDARY}
            >
              Previous
            </button>
            <button
              type="button"
              data-testid="page-next"
              disabled={result.to >= result.total}
              onClick={() => goToPage(result.page + 1)}
              className={BTN_SECONDARY}
            >
              Next
            </button>
          </div>
        </div>
      </>
    )
  }

  return (
    <div data-testid="donors-v2" className={COLUMN}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[28px]/[36px] font-bold tracking-[-0.025em] text-ink md:text-[32px]/[40px]">Donors</h1>
          {choice === null ? (
            <p data-testid="donors-count" className="m-0 text-ink-2 tabular-nums">
              {peopleCount(data.rows.length)}
            </p>
          ) : listView.status === "loading" ? (
            <div aria-hidden="true" className="my-1 h-4 w-28 animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none" />
          ) : listReady && !listIncomplete ? (
            <p data-testid="donors-count" aria-live="polite" className="m-0 text-ink-2 tabular-nums">
              {countLine(listPeople)}
            </p>
          ) : (
            // No count is stated (the list needs attention, or may be incomplete): keep the line's room.
            <div aria-hidden="true" className="h-6" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ViewToggle current="list" />
          <button
            type="button"
            data-testid="open-fields-tags"
            onClick={openSetup}
            className={BTN_TEXT}
          >
            {SETUP_WORDS.open}
          </button>
          <button type="button" data-testid="add-person" onClick={() => setAdding(true)} className={BTN_SECONDARY}>
            <Plus aria-hidden="true" size={18} strokeWidth={1.75} />
            Add a person
          </button>
        </div>
      </header>

      <section aria-label="Find people">
        <ShowMe
          q={state.q}
          onQ={(q) => change({ q })}
          chips={chips}
          onChip={pickChip}
          filters={filters}
          onFilter={pickFilter}
          lists={
            <ListsPicker
              chosenName={listName}
              chosenId={choice?.id ?? null}
              hasChoice={choice !== null}
              lists={lists.data}
              onOpen={lists.refresh}
              onRetry={lists.refresh}
              onEveryone={showEveryone}
              onPick={pickList}
              onNew={manager.newList}
            />
          }
          bar={listBar}
          placeholder={choice === null ? undefined : LIST_WORDS.placeholder}
        />
      </section>

      <div className="flex items-start gap-6">
        <section aria-label="People" className="flex min-w-0 flex-1 flex-col gap-3">
          {!standingOk && (
            <div className="flex flex-wrap items-center gap-x-2">
              <p className="m-0 text-ink-2">Couldn&apos;t work out where people stand.</p>
              <button type="button" onClick={retry} className={BTN_TEXT}>
                Try again
              </button>
            </div>
          )}
          {tickedRows.length > 0 && (
            <BulkBar
              selected={tickedRows}
              tags={data.tags}
              owners={data.owners}
              viewerId={data.viewerId}
              today={data.today}
              onClear={() => setTicked(EMPTY_TICKS)}
              meterSwitches={meterOn && tracked !== null}
              onExport={choice !== null && listReady ? (ids) => exportPeople(ids, false) : undefined}
              onChanged={() => {
                setTicked(EMPTY_TICKS)
                void reloadAfterSave()
              }}
            />
          )}
          <div ref={listBox} className="min-w-0 overflow-hidden rounded-[20px] border border-border">
            {listBody}
          </div>
        </section>
        {wide && preview && <div className="sticky top-6 w-[320px] shrink-0">{preview}</div>}
      </div>

      {!wide && (
        <Sheet
          open={selectedId !== null && !listUnread}
          onOpenChange={(open) => {
            if (!open) setSelectedId(null)
          }}
        >
          <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
            <SheetTitle className="sr-only">{selectedRow?.name ?? "Selected person"}</SheetTitle>
            <SheetDescription className="sr-only">A preview of the selected person.</SheetDescription>
            <div className="px-6 pt-12 pb-6">{preview}</div>
          </SheetContent>
        </Sheet>
      )}

      {manager.dialogs}

      <FieldsTagsSheet
        open={setup && onScreen}
        onClose={() => setSetup(false)}
        onChanged={() => {
          void reload()
          // A field added, renamed or deleted: the fields read with the picker are read again too.
          if (choice !== null && lists.data.status !== "idle") lists.refresh()
        }}
        onShowTag={(id) => {
          setSetup(false)
          sayLeft()
          change({ tagId: id, q: "", chip: "everyone", owner: null, list: null })
        }}
      />

      <AddPersonDialog open={adding} onOpenChange={setAdding} onAdded={(person) => void added(person)} />
    </div>
  )
}
