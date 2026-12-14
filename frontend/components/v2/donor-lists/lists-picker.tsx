"use client"

import * as React from "react"
import Link from "next/link"
import { Check, ChevronDown, Plus } from "lucide-react"

import { getListsV2, type ListsHome } from "@/app/actions/donor-lists"
import { PopoverSheet } from "@/components/v2/donor-lists/popover-sheet"
import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { buttonAccessibleName, buttonLabel, LIST_WORDS, pickerLine } from "@/lib/donor-lists/words"
import type { ReportListItem } from "@/lib/reports-v2/types"

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
const ROW = `${FOCUS} flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl border-0 bg-transparent px-3 py-1.5 text-left text-ink hover:bg-surface-2 focus-visible:-outline-offset-2`
const HEADING = "m-0 px-3 pt-3 pb-1 text-sm/5 font-semibold text-ink-2"
/** Past this many lists the picker gets its filter box. */
const FILTER_FROM = 9
const REPORTS_HREF = "/dashboard?view=saved-reports"

export type ListsData =
  | { status: "idle" | "loading" | "error" }
  | { status: "ready"; mine: ReportListItem[]; shared: ReportListItem[]; home: ListsHome }

/** The viewer's lists, read the first time they are asked for and again on `refresh()`. */
export function useLists(): { data: ListsData; ensure: () => void; refresh: () => void } {
  const [data, setData] = React.useState<ListsData>({ status: "idle" })
  const request = React.useRef(0)
  const status = React.useRef(data.status)
  React.useEffect(() => {
    status.current = data.status
  }, [data.status])

  const refresh = React.useCallback(() => {
    const id = ++request.current
    // Lists already on screen stay there while they are read again.
    setData((prev) => (prev.status === "ready" ? prev : { status: "loading" }))
    void (async () => {
      let next: ListsData = { status: "error" }
      try {
        const res = await getListsV2({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
        if (res.ok) next = { status: "ready", mine: res.mine, shared: res.shared, home: res.home }
      } catch {
        next = { status: "error" }
      }
      if (id !== request.current) return
      setData((prev) => (next.status === "error" && prev.status === "ready" ? prev : next))
    })()
  }, [])

  const ensure = React.useCallback(() => {
    if (status.current === "idle" || status.current === "error") refresh()
  }, [refresh])

  React.useEffect(() => {
    const counter = request
    return () => {
      counter.current++
    }
  }, [])

  return { data, ensure, refresh }
}

function Tick({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center text-indigo-text">
      {on && <Check size={18} strokeWidth={1.75} />}
    </span>
  )
}

function Group(props: {
  label: string
  items: ReportListItem[]
  chosenId: string | null
  onPick: (item: ReportListItem) => void
}) {
  const id = React.useId()
  if (props.items.length === 0) return null
  return (
    <div role="group" aria-labelledby={id}>
      <p id={id} className={HEADING}>
        {props.label}
      </p>
      {props.items.map((item) => {
        const on = item.id === props.chosenId
        return (
          <button
            key={item.id}
            type="button"
            data-testid="list-option"
            data-list-id={item.id}
            data-picker-item=""
            aria-current={on ? "true" : undefined}
            onClick={() => props.onPick(item)}
            className={ROW}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span data-slot="list-name" className="truncate font-semibold">
                {item.title}
              </span>
              <span className="truncate text-sm/5 text-ink-2">{pickerLine(item)}</span>
            </span>
            <Tick on={on} />
          </button>
        )
      })}
    </div>
  )
}

/** The Lists button and what it opens. */
export function ListsPicker(props: {
  /** The chosen list's name; null with no list chosen. */
  chosenName: string | null
  /** The chosen saved list; null for Everyone or an unsaved list. */
  chosenId: string | null
  /** True when any list, saved or not, is chosen. */
  hasChoice: boolean
  lists: ListsData
  onOpen: () => void
  onRetry: () => void
  onEveryone: () => void
  onPick: (item: ReportListItem) => void
  /** Starts a new list; the row is left out until there is a way to. */
  onNew?: () => void
}) {
  const { chosenName, chosenId, hasChoice, lists, onOpen, onRetry, onEveryone, onPick, onNew } = props
  const [open, setOpen] = React.useState(false)
  const [filter, setFilter] = React.useState("")
  const box = React.useRef<HTMLDivElement>(null)

  function setOpenTo(next: boolean) {
    setOpen(next)
    if (next) {
      setFilter("")
      onOpen()
    }
  }

  function close(then: () => void) {
    setOpen(false)
    then()
  }

  /** Up and Down move through the rows; Home and End go to the ends. Typing in the filter box is left alone. */
  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return
    const typing = event.target instanceof HTMLInputElement
    if (typing && (event.key === "Home" || event.key === "End")) return
    const items = Array.from(box.current?.querySelectorAll<HTMLElement>("[data-picker-item]") ?? [])
    if (items.length === 0) return
    event.preventDefault()
    const at = items.indexOf(document.activeElement as HTMLElement)
    let next = at
    if (event.key === "Home") next = 0
    else if (event.key === "End") next = items.length - 1
    else if (event.key === "ArrowDown") next = at < 0 ? 0 : Math.min(items.length - 1, at + 1)
    else next = at <= 0 ? 0 : at - 1
    items[next]?.focus()
  }

  const total = lists.status === "ready" ? lists.mine.length + lists.shared.length : 0
  const needle = filter.trim().toLowerCase()
  const keep = (items: ReportListItem[]) =>
    needle === "" ? items : items.filter((item) => item.title.toLowerCase().includes(needle))

  const trigger = (
    <button
      type="button"
      data-testid="lists-button"
      aria-label={buttonAccessibleName(chosenName)}
      title={chosenName ?? undefined}
      className={`${FOCUS} inline-flex h-[52px] shrink-0 cursor-pointer items-center justify-between gap-2 rounded-2xl border-[1.5px] border-border-strong bg-background px-[18px] font-semibold text-ink hover:bg-surface-2 max-md:w-full`}
    >
      <span className="min-w-0 truncate">{buttonLabel(chosenName)}</span>
      <ChevronDown aria-hidden="true" size={18} strokeWidth={1.75} className="shrink-0 text-ink-2" />
    </button>
  )

  return (
    <PopoverSheet
      open={open}
      onOpenChange={setOpenTo}
      trigger={trigger}
      title={LIST_WORDS.button}
      description="Choose a list of people, or everyone."
    >
      <div ref={box} data-testid="lists-picker" onKeyDown={onKeyDown} className="flex flex-col p-2">
        <button
          type="button"
          data-testid="list-option-everyone"
          data-picker-item=""
          aria-current={hasChoice ? undefined : "true"}
          onClick={() => close(onEveryone)}
          className={ROW}
        >
          <span className="min-w-0 flex-1 truncate font-semibold">{LIST_WORDS.everyone}</span>
          <Tick on={!hasChoice} />
        </button>

        {lists.status === "ready" && total >= FILTER_FROM && (
          <div className="px-1 pt-2">
            <input
              type="text"
              data-testid="lists-filter"
              data-picker-item=""
              aria-label={LIST_WORDS.findAList}
              placeholder={LIST_WORDS.findAList}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              maxLength={100}
              autoComplete="off"
              className="h-11 w-full rounded-xl border-[1.5px] border-border-strong bg-background px-3 text-ink outline-none placeholder:text-ink-3 focus:border-indigo"
            />
          </div>
        )}

        {(lists.status === "idle" || lists.status === "loading") && (
          <div aria-busy="true" className="flex flex-col gap-1 pt-2">
            <span className="sr-only">Loading your lists</span>
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex min-h-11 items-center px-3">
                <div className="h-5 w-40 animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none" />
              </div>
            ))}
          </div>
        )}

        {lists.status === "error" && (
          <div className="flex flex-wrap items-center gap-x-2 px-3 pt-2">
            <p className="m-0 text-ink-2">{LIST_WORDS.pickerError}</p>
            <button type="button" data-picker-item="" onClick={onRetry} className={BTN_TEXT}>
              {LIST_WORDS.tryAgain}
            </button>
          </div>
        )}

        {lists.status === "ready" && total === 0 && (
          <div data-testid="lists-none" className="flex flex-col gap-1 px-3 pt-3 pb-1">
            <p className="m-0 font-semibold">{LIST_WORDS.noListsTitle}</p>
            <p className="m-0 text-sm/5 text-ink-2">{LIST_WORDS.noListsBody}</p>
          </div>
        )}

        {lists.status === "ready" && total > 0 && (
          <>
            <Group label={LIST_WORDS.yourLists} items={keep(lists.mine)} chosenId={chosenId} onPick={(item) => close(() => onPick(item))} />
            <Group label={LIST_WORDS.sharedWithYou} items={keep(lists.shared)} chosenId={chosenId} onPick={(item) => close(() => onPick(item))} />
          </>
        )}

        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 border-t border-border px-1 pt-2">
          {onNew ? (
            <button type="button" data-testid="lists-new" data-picker-item="" onClick={() => close(onNew)} className={BTN_TEXT}>
              <Plus aria-hidden="true" size={18} strokeWidth={1.75} />
              {LIST_WORDS.newList}
            </button>
          ) : (
            <span />
          )}
          <Link
            href={REPORTS_HREF}
            prefetch={false}
            data-testid="lists-all-reports"
            data-picker-item=""
            onClick={() => setOpen(false)}
            className={BTN_TEXT}
          >
            {LIST_WORDS.allReports}
          </Link>
        </div>
      </div>
    </PopoverSheet>
  )
}
