"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"

import { getGivingShellV2 } from "@/app/actions/giving"
import { useNav } from "@/components/nav-context"
import { AddGiftSheet } from "@/components/v2/giving/add-gift-sheet"
import { AllGifts } from "@/components/v2/giving/all-gifts"
import { GivingSkeleton } from "@/components/v2/giving/giving-skeleton"
import { GivingTabs, panelDomId, tabDomId } from "@/components/v2/giving/giving-tabs"
import { Trends } from "@/components/v2/giving/trends"
import { FundsSheet } from "@/components/v2/giving/funds-sheet"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { ADD_GIFT_PARAM } from "@/lib/giving/add-gift"
import { FUNDS_PARAM, OPTIONS_WORDS } from "@/lib/giving/options"
import { DEFAULT_QUERY } from "@/lib/giving/query"
import {
  DEFAULT_GIVING_STATE,
  GIVING_STATE_KEY,
  parseGivingState,
  serialiseGivingState,
} from "@/lib/giving/list-state"
import type { GiftsQuery, GivingListState, GivingShell, GivingTab, IsoDate, TrendsYear } from "@/lib/giving/types"

const COLUMN = "mx-auto flex w-full min-w-0 max-w-[1440px] flex-col gap-7 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
const STALE_AFTER_MS = 60_000

function Header({ onAdd, onFunds }: { onAdd?: () => void; onFunds?: () => void }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <h1 className="m-0 text-[28px]/[36px] font-bold tracking-[-0.025em] text-ink md:text-[32px]/[40px]">Giving</h1>
      {/* Only once the frame has loaded: the sheet needs today and the organisation's labels. */}
      {onAdd && (
        <div className="flex flex-wrap items-center gap-3">
          {onFunds && (
            <button type="button" data-testid="open-funds" onClick={onFunds} className={BTN_TEXT}>
              {OPTIONS_WORDS.open}
            </button>
          )}
          <button type="button" data-testid="add-gift-by-hand" onClick={onAdd} className={BTN_SECONDARY}>
            Add a gift by hand
          </button>
        </div>
      )}
    </header>
  )
}

/** True once when the address asks for a sheet ("?add=1", "?funds=1"); the word is then taken out of the address. */
function takeWordFromAddress(word: string): boolean {
  const params = new URLSearchParams(window.location.search)
  if (!params.has(word)) return false
  params.delete(word)
  const rest = params.toString()
  window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`)
  return true
}

/** A tab named in the address ("?tab=trends"), read once, and taken out of the address. */
function takeTabFromAddress(): GivingTab | null {
  const params = new URLSearchParams(window.location.search)
  const value = params.get("tab")
  if (value !== "trends" && value !== "gifts") return null
  params.delete("tab")
  const rest = params.toString()
  // Straight to the history (not router.replace), as the donors list does; every other parameter stays.
  window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`)
  return value
}

/** The Experience v2 Giving screen: the header, the tabs and the two tab panels. */
export function GivingV2() {
  const { activeView } = useNav()
  const onScreen = activeView === "donations"
  const [shell, setShell] = React.useState<GivingShell | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [state, setState] = React.useState<GivingListState>(DEFAULT_GIVING_STATE)
  const [visited, setVisited] = React.useState<GivingTab[]>([])
  /** Counts the changes made to gifts on All gifts, so Trends knows its numbers are out of date. */
  const [giftsVersion, setGiftsVersion] = React.useState(0)
  /** Counts the gifts added by hand, so All gifts reads its list again. */
  const [addedVersion, setAddedVersion] = React.useState(0)
  const [adding, setAdding] = React.useState(false)
  // Read so that asking for the sheet again while Giving is already on screen (the search box's "Log a gift") is noticed.
  const search = useSearchParams()
  const addAsked = search.has(ADD_GIFT_PARAM)
  const [funds, setFunds] = React.useState(false)
  const fundsAsked = search.has(FUNDS_PARAM)

  const requestId = React.useRef(0)
  const hasShell = React.useRef(false)
  const restored = React.useRef(false)
  const addressTab = React.useRef<GivingTab | null>(null)
  const shellLoadedAt = React.useRef<number | null>(null)

  const load = React.useCallback(async (silent: boolean): Promise<void> => {
    const id = ++requestId.current
    const quiet = silent && hasShell.current
    try {
      const result = await getGivingShellV2({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      if (id !== requestId.current) return
      if (!result.ok) {
        if (!quiet) setFailed(true)
        return
      }
      if (!restored.current) {
        restored.current = true
        let next = DEFAULT_GIVING_STATE
        try {
          next = parseGivingState(window.sessionStorage.getItem(GIVING_STATE_KEY))
        } catch {
          // Storage can throw (private mode, blocked): start from the default.
        }
        if (addressTab.current !== null) next = { ...next, tab: addressTab.current }
        setState(next)
      }
      hasShell.current = true
      shellLoadedAt.current = Date.now()
      setShell(result.data)
      setFailed(false)
    } catch {
      if (id !== requestId.current) return
      if (!quiet) setFailed(true)
    }
  }, [])

  React.useEffect(() => {
    void Promise.resolve().then(() => load(false))
  }, [load])

  // Every time Giving comes on screen (it stays mounted while other views show): a tab named in
  // the address is taken once, and what the frame knows (today, the options, the QuickBooks
  // count) is read again after a minute away.
  React.useEffect(() => {
    if (!onScreen) return
    const tab = takeTabFromAddress()
    if (tab !== null) {
      if (restored.current) void Promise.resolve().then(() => setState((s) => ({ ...s, tab })))
      else addressTab.current = tab
    }
    const at = shellLoadedAt.current
    if (at !== null && Date.now() - at > STALE_AFTER_MS) void load(true)
  }, [onScreen, load])

  React.useEffect(() => {
    if (!onScreen || !addAsked) return
    if (takeWordFromAddress(ADD_GIFT_PARAM)) {
      void Promise.resolve().then(() => {
        setFunds(false)
        setAdding(true)
      })
    }
  }, [onScreen, addAsked])

  React.useEffect(() => {
    if (!onScreen || !fundsAsked) return
    if (takeWordFromAddress(FUNDS_PARAM)) {
      void Promise.resolve().then(() => {
        setAdding(false)
        setFunds(true)
      })
    }
  }, [onScreen, fundsAsked])

  // Leaving Giving puts the sheet away for good; it must not come back, blank, on the way back.
  React.useEffect(() => {
    if (!onScreen) {
      void Promise.resolve().then(() => {
        setAdding(false)
        setFunds(false)
      })
    }
  }, [onScreen])

  const retry = React.useCallback(() => {
    setFailed(false)
    void load(false)
  }, [load])

  const reloadShell = React.useCallback(() => {
    void load(true)
  }, [load])

  // Remember tab, words, filters, sort, page and year for the browser tab. Only once the first
  // data (and the remembered state) is in, so the default never overwrites what was saved.
  const loaded = shell !== null
  React.useEffect(() => {
    if (!loaded) return
    try {
      window.sessionStorage.setItem(GIVING_STATE_KEY, serialiseGivingState(state))
    } catch {
      // Not remembered; nothing else depends on it.
    }
  }, [state, loaded])

  const onTabChange = React.useCallback((tab: GivingTab) => setState((s) => ({ ...s, tab })), [])
  const onGiftsChange = React.useCallback(
    (next: { query: GiftsQuery; page: number }) => setState((s) => ({ ...s, query: next.query, page: next.page })),
    []
  )
  const onYearChange = React.useCallback((year: TrendsYear) => setState((s) => ({ ...s, year })), [])
  const onGiftsChanged = React.useCallback(() => setGiftsVersion((n) => n + 1), [])
  // One sheet at a time: they share the same place on the screen.
  const openAdd = React.useCallback(() => {
    setFunds(false)
    setAdding(true)
  }, [])
  const openFunds = React.useCallback(() => {
    setAdding(false)
    setFunds(true)
  }, [])
  const closeFunds = React.useCallback(() => setFunds(false), [])
  const closeAdd = React.useCallback(() => setAdding(false), [])
  const onGiftAdded = React.useCallback(() => {
    setGiftsVersion((n) => n + 1)
    setAddedVersion((n) => n + 1)
    void load(true)
  }, [load])
  /** A fund or category was added, renamed, moved or deleted: pickers, rows and Trends read again. */
  const onFundsChanged = onGiftAdded
  const onShowNoFund = React.useCallback(
    (range: { from: IsoDate; to: IsoDate }) =>
      setState((s) => ({
        ...s,
        tab: "gifts",
        query: { ...DEFAULT_QUERY, fund: "none", dates: { kind: "between", from: range.from, to: range.to } },
        page: 0,
      })),
    []
  )

  // Each tab is mounted the first time it is opened, then kept (hidden) so it keeps its place.
  if (shell !== null && !visited.includes(state.tab)) setVisited([...visited, state.tab])

  if (shell === null) {
    if (!failed) return <GivingSkeleton />
    return (
      <div data-testid="giving-v2" className={COLUMN}>
        <Header />
        <SectionError onRetry={retry} />
      </div>
    )
  }

  const mounted = new Set<GivingTab>([...visited, state.tab])

  return (
    <div data-testid="giving-v2" className={COLUMN}>
      <Header onAdd={openAdd} onFunds={openFunds} />
      <GivingTabs current={state.tab} onChange={onTabChange} />
      {/* Both panels always exist, so each tab's aria-controls points at something; their content mounts on first open. */}
      <div
        role="tabpanel"
        id={panelDomId("gifts")}
        aria-labelledby={tabDomId("gifts")}
        hidden={state.tab !== "gifts"}
        className="min-w-0"
      >
        {mounted.has("gifts") && (
          <AllGifts
            shell={shell}
            query={state.query}
            page={state.page}
            onChange={onGiftsChange}
            onShellStale={reloadShell}
            onGiftsChanged={onGiftsChanged}
            onAdd={openAdd}
            reloadKey={addedVersion}
            adding={adding}
            active={onScreen && state.tab === "gifts"}
          />
        )}
      </div>
      <div
        role="tabpanel"
        id={panelDomId("trends")}
        aria-labelledby={tabDomId("trends")}
        hidden={state.tab !== "trends"}
        className="min-w-0"
      >
        {mounted.has("trends") && (
          <Trends
            shell={shell}
            year={state.year}
            onYearChange={onYearChange}
            onShowNoFund={onShowNoFund}
            onAdd={openAdd}
            active={onScreen && state.tab === "trends"}
            refreshKey={giftsVersion}
          />
        )}
      </div>
      <AddGiftSheet open={adding && onScreen} shell={shell} onClose={closeAdd} onSaved={onGiftAdded} onShellStale={reloadShell} />
      <FundsSheet open={funds && onScreen} onClose={closeFunds} onChanged={onFundsChanged} />
    </div>
  )
}
