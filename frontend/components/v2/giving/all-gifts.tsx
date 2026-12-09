"use client"

import * as React from "react"
import { toast } from "sonner"

import { getGiftsPageV2, retryGiftQuickBooksV2 } from "@/app/actions/giving"
import { GiftDialog, type GiftDialogKind, type OpenGiftDialog } from "@/components/v2/giving/gift-dialogs"
import { GiftPanel } from "@/components/v2/giving/gift-panel"
import { GiftsBar } from "@/components/v2/giving/gifts-bar"
import { GiftsFilter } from "@/components/v2/giving/gifts-filter"
import { ActiveFilters, GiftsShowMe } from "@/components/v2/giving/gifts-show-me"
import { GiftsTable } from "@/components/v2/giving/gifts-table"
import { GiftsListSkeleton } from "@/components/v2/giving/giving-skeleton"
import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { showingLine } from "@/lib/giving/format"
import {
  DEFAULT_QUERY,
  activeFilters,
  applyShortcut,
  clearFilter,
  queriesEqual,
  shortcutOf,
  type FilterKey,
} from "@/lib/giving/query"
import type { GiftRow, GiftSort, GiftsPage, GiftsQuery, GivingShell, ShortcutKey } from "@/lib/giving/types"

const PAGE_SIZE = 50
const STALE_AFTER_MS = 60_000
const EMPTY_TICKS: ReadonlySet<string> = new Set()

export interface AllGiftsProps {
  shell: GivingShell
  query: GiftsQuery
  page: number
  onChange: (next: { query: GiftsQuery; page: number }) => void
  /** Ask the parent to reload the shell quietly (after a QuickBooks retry, or when an option turned out to be gone). */
  onShellStale: () => void
  /** Opens the add-a-gift sheet. */
  onAdd: () => void
  /** Changes when a gift was added by hand: the list is read again. */
  reloadKey: number
  /** True while the add-a-gift sheet is open: it takes the place of a gift's details. */
  adding: boolean
  /** A gift was changed here: other tabs' numbers are out of date. */
  onGiftsChanged: () => void
  active: boolean
}

/** The All gifts tab: find a gift, fix it, mark it thanked, see whether it reached QuickBooks. */
export function AllGifts({ shell, query, page, onChange, onShellStale, onGiftsChanged, onAdd, reloadKey, adding, active }: AllGiftsProps) {
  const timeZone = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, [])

  const [result, setResult] = React.useState<GiftsPage | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [ticked, setTicked] = React.useState<ReadonlySet<string>>(EMPTY_TICKS)
  const [selected, setSelected] = React.useState<GiftRow | null>(null)
  /** The open window. Its rows are fixed when it opens, so nothing else changing can empty it while it is open. */
  const [dialog, setDialog] = React.useState<(OpenGiftDialog & { from: "ticked" | "panel" }) | null>(null)
  const dialogCount = React.useRef(0)
  const [filterOpen, setFilterOpen] = React.useState(false)
  const [retrying, setRetrying] = React.useState<string | null>(null)
  const [prev, setPrev] = React.useState({ query, page })
  const [boxReset, setBoxReset] = React.useState(0)

  const requestId = React.useRef(0)
  const hasData = React.useRef(false)
  const loadedAt = React.useRef<number | null>(null)
  /** What the list on screen was loaded for; the load effect skips it. */
  const requested = React.useRef<{ query: GiftsQuery; page: number } | null>(null)
  const latest = React.useRef({ query, page, onChange })
  const activeRef = React.useRef(active)
  const listBox = React.useRef<HTMLDivElement>(null)
  /** Set by a write: if the gift in the panel is gone from the reloaded page, the panel closes rather than show old values. */
  const dropMissing = React.useRef(false)

  React.useEffect(() => {
    latest.current = { query, page, onChange }
  }, [query, page, onChange])

  // Changing the words, a filter or the sort drops the ticks and the selection; paging drops the ticks.
  if (!queriesEqual(prev.query, query) || prev.page !== page) {
    if (!queriesEqual(prev.query, query)) setSelected(null)
    setTicked(EMPTY_TICKS)
    setDialog(null)
    setPrev({ query, page })
  }

  // ── Loading ───────────────────────────────────────────────────────────────

  const fetchPage = React.useCallback(
    async (q: GiftsQuery, p: number, quiet: boolean): Promise<boolean> => {
      const id = ++requestId.current
      const keepRows = quiet && hasData.current
      if (!keepRows) {
        setBusy(true)
        setFailed(false)
      }
      try {
        const res = await getGiftsPageV2({ query: q, page: p, timeZone })
        if (id !== requestId.current) return true
        if (!res.ok) {
          if (!keepRows) setFailed(true)
          setBusy(false)
          return false
        }
        const data = res.data
        hasData.current = true
        loadedAt.current = Date.now()
        requested.current = { query: q, page: data.page }
        setResult(data)
        setFailed(false)
        setBusy(false)
        // The panel's copy is refreshed from the newest page. A gift no longer on it keeps its last
        // copy, unless a write just changed it (it left the filter): then the panel closes.
        const drop = dropMissing.current
        dropMissing.current = false
        setSelected((cur) => (cur === null ? cur : (data.rows.find((r) => r.id === cur.id) ?? (drop ? null : cur))))
        // The page asked for was past the end: adopt the one that came back.
        if (data.page !== p) latest.current.onChange({ query: q, page: data.page })
        return true
      } catch {
        if (id !== requestId.current) return true
        if (!keepRows) setFailed(true)
        setBusy(false)
        return false
      }
    },
    [timeZone]
  )

  React.useEffect(() => {
    const r = requested.current
    if (r !== null && r.page === page && queriesEqual(r.query, query)) return
    void Promise.resolve().then(() => fetchPage(query, page, false))
  }, [query, page, fetchPage])

  const reloadQuietly = React.useCallback(() => {
    void fetchPage(latest.current.query, latest.current.page, true)
  }, [fetchPage])

  // The two sheets share one place on screen: opening or closing the add sheet puts the details away.
  React.useEffect(() => {
    if (adding) void Promise.resolve().then(() => setSelected(null))
  }, [adding])

  const seenReloadKey = React.useRef(reloadKey)
  React.useEffect(() => {
    if (seenReloadKey.current === reloadKey) return
    seenReloadKey.current = reloadKey
    reloadQuietly()
  }, [reloadKey, reloadQuietly])

  const afterWrite = React.useCallback(() => {
    setTicked(EMPTY_TICKS)
    setDialog(null)
    dropMissing.current = true
    onGiftsChanged()
    reloadQuietly()
  }, [reloadQuietly, onGiftsChanged])

  /** After an Undo (possibly minutes later): reload only; ticks and any open window are left alone. */
  const afterUndo = React.useCallback(() => {
    dropMissing.current = true
    onGiftsChanged()
    reloadQuietly()
  }, [reloadQuietly, onGiftsChanged])

  const retryLoad = React.useCallback(() => {
    void fetchPage(latest.current.query, latest.current.page, false)
  }, [fetchPage])

  // This tab stays mounted but hidden; coming back to it, or to the browser tab, after a minute reads the list again.
  React.useEffect(() => {
    activeRef.current = active
    if (active) staleCheck()

    function staleCheck() {
      const at = loadedAt.current
      if (at !== null && Date.now() - at > STALE_AFTER_MS) reloadQuietly()
    }
    function onVisible() {
      if (document.visibilityState === "visible" && activeRef.current) staleCheck()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [active, reloadQuietly])

  // ── Changes ───────────────────────────────────────────────────────────────

  const changeQuery = React.useCallback(
    (next: GiftsQuery) => onChange({ query: next, page: 0 }),
    [onChange]
  )
  const pushWords = React.useCallback((q: string) => changeQuery({ ...latest.current.query, q }), [changeQuery])

  /** Words and every filter off; the box is emptied even if its text was not sent yet. */
  function showEverything() {
    setBoxReset((n) => n + 1)
    changeQuery(applyShortcut(query, "everything"))
  }

  function pickShortcut(key: ShortcutKey) {
    // Pressing a shortcut that is on switches it off.
    if (key === "everything" || shortcutOf(query) === key) showEverything()
    else changeQuery(applyShortcut(query, key))
  }

  function goToPage(next: number) {
    onChange({ query, page: next })
    requestAnimationFrame(() => listBox.current?.scrollIntoView({ block: "nearest" }))
  }

  function sortBy(sort: GiftSort) {
    changeQuery({ ...query, sort })
  }

  function tick(id: string, on: boolean) {
    setTicked((cur) => {
      const next = new Set(cur)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  async function retryQuickBooks(gift: GiftRow) {
    setRetrying(gift.id)
    try {
      const res = await retryGiftQuickBooksV2({ id: gift.id })
      if (res.ok && res.synced) {
        toast.success("Sent to QuickBooks.")
        setSelected((cur) => (cur && cur.id === gift.id ? { ...cur, qbStatus: "synced", qbError: null } : cur))
      } else if (res.ok) {
        setSelected((cur) => (cur && cur.id === gift.id ? { ...cur, qbStatus: "failed", qbError: res.error } : cur))
      } else {
        toast.error("Couldn't try again. Please try once more.")
      }
    } catch {
      toast.error("Couldn't try again. Please try once more.")
    } finally {
      setRetrying(null)
    }
    onShellStale()
    reloadQuietly()
  }

  // ── What shows ────────────────────────────────────────────────────────────

  const rows = result?.rows
  const tickedRows = React.useMemo(() => (rows ?? []).filter((r) => ticked.has(r.id)), [rows, ticked])
  /**
   * The open window with the newest copy of each of its gifts from the list (a reload after Undo
   * may land while it is open), and the copy it opened with for a gift no longer on the page.
   * Memoised so its identity only changes when the data does.
   */
  const liveDialog = React.useMemo(() => {
    if (dialog === null) return null
    const byId = new Map((rows ?? []).map((r) => [r.id, r]))
    const fresh = dialog.rows.map((r) => byId.get(r.id) ?? r)
    return fresh.every((r, i) => r === dialog.rows[i]) ? dialog : { ...dialog, rows: fresh }
  }, [dialog, rows])
  const dialogCallbacks = {
    shell,
    onClose: () => setDialog(null),
    onDone: afterWrite,
    onReload: afterUndo,
    onShellStale,
  }

  function openDialog(kind: GiftDialogKind, from: "ticked" | "panel") {
    const forRows = from === "panel" ? (selected ? [selected] : []) : tickedRows
    if (forRows.length === 0) return
    setDialog({ kind, from, rows: forRows, id: ++dialogCount.current })
  }

  const filters = activeFilters(query, { ...shell })
  const shortcut = shortcutOf(query)
  const offerFailed = shell.failedPushes > 0 || query.quickbooks === "failed"
  const noGiftsAtAll = result !== null && result.total === 0 && queriesEqual({ ...query, sort: DEFAULT_QUERY.sort }, DEFAULT_QUERY)

  let listBody: React.ReactNode
  if (failed) {
    listBody = (
      <div data-testid="gifts-error" className="px-6 py-10">
        <SectionError onRetry={retryLoad} />
      </div>
    )
  } else if (result === null) {
    listBody = <GiftsListSkeleton />
  } else if (noGiftsAtAll) {
    listBody = (
      <div data-testid="gifts-empty" className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <p className="m-0 text-lg font-semibold">No gifts yet.</p>
        <p className="m-0 max-w-[48ch] text-ink-2">Connect QuickBooks and they arrive on their own, or add one by hand.</p>
        <button type="button" data-testid="gifts-empty-add" onClick={onAdd} className={BTN_SECONDARY}>
          Add a gift by hand
        </button>
      </div>
    )
  } else if (result.total === 0) {
    listBody = (
      <div data-testid="gifts-empty" className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <p className="m-0 text-lg font-semibold">No gifts match that.</p>
        <p className="m-0 max-w-[44ch] text-ink-2">Try a shorter name, or clear a filter.</p>
        <button type="button" onClick={showEverything} className={BTN_SECONDARY}>
          Show everything
        </button>
      </div>
    )
  } else {
    const lastPage = (result.page + 1) * PAGE_SIZE >= result.total
    listBody = (
      <>
        <GiftsTable
          rows={result.rows}
          today={shell.today}
          timeZone={timeZone}
          showQuickBooks={shell.showQuickBooks}
          sort={query.sort}
          onSort={sortBy}
          selectedId={selected?.id ?? null}
          onSelect={(id) => setSelected(result.rows.find((r) => r.id === id) ?? null)}
          ticked={ticked}
          onTick={tick}
          onTickAll={(on) => setTicked(on ? new Set(result.rows.map((r) => r.id)) : EMPTY_TICKS)}
        />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3.5 text-ink-2 tabular-nums">
          <p data-testid="gifts-showing-line" aria-live="polite" className="m-0">
            {showingLine({ page: result.page, pageSize: PAGE_SIZE, total: result.total })}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="gifts-page-prev"
              disabled={result.page <= 0}
              onClick={() => goToPage(result.page - 1)}
              className={BTN_SECONDARY}
            >
              Previous
            </button>
            <button
              type="button"
              data-testid="gifts-page-next"
              disabled={lastPage}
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
    <div data-testid="all-gifts" className="flex flex-col gap-5">
      <section aria-label="Find gifts" className="flex flex-col gap-3">
        <GiftsShowMe
          q={query.q}
          onQ={pushWords}
          shortcut={shortcut}
          offerFailed={offerFailed}
          onShortcut={pickShortcut}
          onFilter={() => setFilterOpen(true)}
          resetKey={boxReset}
        />
        <ActiveFilters
          filters={filters}
          onRemove={(key: FilterKey) => changeQuery(clearFilter(query, key))}
          onClearAll={showEverything}
        />
      </section>

      <section aria-label="Gifts" className="flex min-w-0 flex-col gap-3">
        {tickedRows.length > 0 && (
          <GiftsBar
            count={tickedRows.length}
            onAction={(kind) => openDialog(kind, "ticked")}
            onClear={() => setTicked(EMPTY_TICKS)}
          />
        )}
        <div ref={listBox} className="min-w-0 overflow-hidden rounded-[20px] border border-border">
          <div
            aria-busy={busy}
            className={`transition-opacity duration-150 motion-reduce:transition-none ${busy && result !== null ? "opacity-60" : ""}`}
          >
            {listBody}
          </div>
        </div>
      </section>

      <GiftPanel
        gift={adding ? null : selected}
        timeZone={timeZone}
        retrying={selected !== null && retrying === selected.id}
        windowOpen={dialog?.from === "panel"}
        onClose={() => setSelected(null)}
        onChange={(kind) => openDialog(kind, "panel")}
        onRetry={(gift) => void retryQuickBooks(gift)}
      >
        {/* Inside the panel, so Radix treats it as a layer of the panel: typing in it never closes the panel. */}
        <GiftDialog dialog={liveDialog?.from === "panel" ? liveDialog : null} {...dialogCallbacks} />
      </GiftPanel>
      <GiftDialog dialog={liveDialog?.from === "ticked" ? liveDialog : null} {...dialogCallbacks} />
      <GiftsFilter open={filterOpen} onOpenChange={setFilterOpen} query={query} shell={shell} onApply={changeQuery} />
    </div>
  )
}
