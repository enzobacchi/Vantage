"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowDown, ArrowUp, Check } from "lucide-react"

import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { Chip } from "@/components/v2/chip"
import { ScoutLine } from "@/components/v2/scout-line"
import { lastGiftCell, ownerLabel, townOf } from "@/lib/donors-list/format"
import { money } from "@/lib/donor-profile/format"
import { resolvePeriod } from "@/lib/reports-v2/criteria"
import {
  FIRST_ROWS,
  PAGE_SIZE,
  answerSentence,
  defaultSort,
  fixedCopyLine,
  pageOf,
  periodPhrase,
  showingLine,
  showingRange,
  sortRows,
  understoodLine,
  type Resolve,
} from "@/lib/reports-v2/results"
import type {
  Answer,
  FixedCopy,
  Lookups,
  ReportListItem,
  ReportRow,
  ReportsHome,
  Sort,
  SortKey,
} from "@/lib/reports-v2/types"

// ── What the answer area can show ───────────────────────────────────────────

export type StoredTable = { status: "loading" } | { status: "failed" } | { status: "ready"; table: FixedCopy }

export type Shown =
  | { kind: "loading" }
  /** A run, an open or a question failed. */
  | { kind: "failed" }
  /** Conditions and their people. `saved` is the stored report this answer belongs to, if any. */
  | { kind: "live"; answer: Answer; saved: ReportListItem | null; justSaved: string | null; saving: boolean }
  /** A fixed copy or a saved list: a stored table shown as it is. */
  | { kind: "stored"; item: ReportListItem; table: StoredTable }
  | { kind: "not_a_list"; aboutCampaign: boolean }
  | { kind: "message"; message: "unclear" | "limit" | "busy" | "unavailable" | "gone" }

/** The words the shared sentence helpers need, from the page's home data. */
export function reportWords(home: ReportsHome): { lookups: Lookups; resolve: Resolve } {
  const clock = { today: home.today, fiscalYearStartMonth: home.fiscalYearStartMonth }
  return {
    lookups: { viewerId: home.viewerId, team: home.team, tags: home.tags, clock, fields: home.fields },
    resolve: (period) => resolvePeriod(period, clock),
  }
}

export interface ReportViewProps {
  shown: Shown
  /** The live answer's conditions differ from the saved report's. */
  edited: boolean
  home: ReportsHome
  onRetry: () => void
  onRetryTable: () => void
  onChange: () => void
  onSave: () => void
  onSaveChanges: () => void
  onShare: () => void
  onExport: () => void
  onUndo: () => void
  onOpenPerson: (id: string) => void
  onAskScout: () => void
  onBuild: () => void
}

// ── Shared pieces ───────────────────────────────────────────────────────────

const CELL = "px-4 align-middle"
const HEAD_BASE = `${CELL} py-3.5 text-sm/5 font-semibold text-ink-2`
const HEAD = `${HEAD_BASE} text-left`
const STICKY = "sticky left-0 z-10"
const SORT_BTN = `${LINK_FOCUS} -mx-2 inline-flex h-11 items-center gap-1.5 px-2 font-semibold text-ink-2 hover:text-ink`
const STORED_FIRST_ROWS = 100

const count = (n: number): string => n.toLocaleString("en-US")

function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

function AnswerLoading() {
  return (
    <div aria-busy="true" data-testid="answer-loading" className="flex flex-col gap-4">
      <span className="sr-only">Loading</span>
      <Block className="h-9 w-full max-w-[640px]" />
      <Block className="h-5 w-72 max-w-full" />
      <div className="min-w-0 overflow-hidden rounded-[20px] border border-border">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`flex min-h-[60px] items-center gap-4 px-5 ${i > 0 ? "border-t border-border" : ""}`}>
            <Block className="h-5 w-48 max-w-full" />
            <Block className="ml-auto hidden h-5 w-24 sm:block" />
          </div>
        ))}
      </div>
    </div>
  )
}

function TryAgain({ onRetry, testId }: { onRetry: () => void; testId: string }) {
  return (
    <div data-testid={testId} className="flex flex-wrap items-center gap-x-2">
      <p className="m-0 text-ink-2">Couldn&apos;t load this.</p>
      <button type="button" onClick={onRetry} className={BTN_TEXT}>
        Try again
      </button>
    </div>
  )
}

type DirName = "ascending" | "descending" | "none"

function SortArrow({ dir }: { dir: DirName }) {
  if (dir === "none") return null
  const Icon = dir === "ascending" ? ArrowUp : ArrowDown
  return <Icon aria-hidden="true" size={18} strokeWidth={1.5} />
}

function Dash({ why }: { why: string }) {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{why}</span>
    </>
  )
}

function LastGift({ row, today }: { row: ReportRow; today: string }) {
  const text = lastGiftCell(row.lastGiftAmount, row.lastGiftDate, today)
  const at = text.indexOf(" · ")
  if (at < 0) return <>{text}</>
  return (
    <>
      <span className="font-semibold">{text.slice(0, at)}</span>
      <span className="text-sm text-ink-2">{text.slice(at)}</span>
    </>
  )
}

// ── The answer's list ───────────────────────────────────────────────────────

interface AnswerTableProps {
  rows: ReportRow[]
  hasWindow: boolean
  windowHeading: string
  showOwner: boolean
  home: ReportsHome
  onOpenPerson: (id: string) => void
}

function AnswerTable({ rows, hasWindow, windowHeading, showOwner, home, onOpenPerson }: AnswerTableProps) {
  const [sort, setSort] = React.useState<Sort>(() => defaultSort(hasWindow))
  const [showAll, setShowAll] = React.useState(false)
  const [page, setPage] = React.useState(0)
  const box = React.useRef<HTMLDivElement>(null)

  const sorted = React.useMemo(() => sortRows(rows, sort), [rows, sort])
  const paged = pageOf(sorted, page, PAGE_SIZE)
  const visible = showAll ? paged.rows : sorted.slice(0, FIRST_ROWS)

  function sortBy(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" ? "asc" : "desc" }))
    setPage(0)
  }

  function goTo(next: number) {
    setPage(next)
    requestAnimationFrame(() => box.current?.scrollIntoView({ block: "nearest" }))
  }

  const ariaSort = (key: SortKey): DirName => (sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none")
  const minWidth = 560 + (hasWindow ? 80 : 0) + (showOwner ? 80 : 0)

  return (
    <div ref={box} data-testid="reports-table-box" className="min-w-0 overflow-hidden rounded-[20px] border border-border">
      {/* `relative`: the hidden labels in the cells are absolutely positioned and would otherwise make the page scroll sideways. */}
      <div className="relative overflow-x-auto">
        <table
          data-testid="reports-table"
          aria-live="off"
          style={{ minWidth }}
          className="w-full table-fixed border-separate border-spacing-0 text-left"
        >
          <colgroup>
            <col />
            <col className="w-[160px]" />
            {hasWindow && <col className="w-[132px]" />}
            <col className="w-[164px]" />
            {showOwner && <col className="w-[112px]" />}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" aria-sort={ariaSort("name")} className={`${STICKY} bg-background ${HEAD}`}>
                <button type="button" data-testid="sort-name" onClick={() => sortBy("name")} className={SORT_BTN}>
                  Name
                  <SortArrow dir={ariaSort("name")} />
                </button>
              </th>
              <th scope="col" className={HEAD}>
                Town
              </th>
              {hasWindow && (
                <th scope="col" aria-sort={ariaSort("window")} className={`${HEAD_BASE} text-right`}>
                  <button
                    type="button"
                    data-testid="sort-window"
                    onClick={() => sortBy("window")}
                    className={`${SORT_BTN} ml-auto`}
                  >
                    {windowHeading}
                    <SortArrow dir={ariaSort("window")} />
                  </button>
                </th>
              )}
              <th scope="col" aria-sort={ariaSort("lastGift")} className={HEAD}>
                <button type="button" data-testid="sort-last-gift" onClick={() => sortBy("lastGift")} className={SORT_BTN}>
                  Last gift
                  <SortArrow dir={ariaSort("lastGift")} />
                </button>
              </th>
              {showOwner && (
                <th scope="col" className={HEAD}>
                  Owner
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const cell = `${CELL} h-[60px] border-t border-border bg-background py-2`
              const town = townOf(row)
              const owner = ownerLabel(row.ownerId, home.team, home.viewerId)
              return (
                <tr key={row.id} data-testid="report-row" data-donor-id={row.id}>
                  <td className={`${STICKY} ${cell}`}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <button
                        type="button"
                        data-testid="row-name"
                        onClick={() => onOpenPerson(row.id)}
                        className={`${LINK_FOCUS} relative text-left font-semibold text-ink after:absolute after:inset-x-0 after:-inset-y-2.5 after:content-['']`}
                      >
                        <span className="line-clamp-2 break-words">{row.name}</span>
                      </button>
                      {home.features.touchpointMeter && row.ready && <Chip variant="ready">Ready to ask</Chip>}
                    </div>
                  </td>
                  <td data-testid="row-town" className={`${cell} truncate text-[15px] text-ink-2`}>
                    {town ?? <Dash why="No town on file" />}
                  </td>
                  {hasWindow && (
                    <td data-testid="row-window" className={`${cell} text-right font-semibold tabular-nums`}>
                      {row.windowTotal === null ? <Dash why="No total" /> : money(row.windowTotal)}
                    </td>
                  )}
                  <td data-testid="row-last-gift" className={`${cell} tabular-nums`}>
                    {row.lastGiftDate === null ? <Dash why="No gift on record" /> : <LastGift row={row} today={home.today} />}
                  </td>
                  {showOwner && (
                    <td data-testid="row-owner" className={`${cell} truncate text-[15px] ${owner.muted ? "text-ink-3" : "text-ink-2"}`}>
                      {owner.text}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {rows.length > FIRST_ROWS && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-2 text-ink-2 tabular-nums">
          <p data-testid="showing-line" className="m-0">
            {showAll ? showingRange(paged.from, paged.to, rows.length) : showingLine(FIRST_ROWS, rows.length)}
          </p>
          {!showAll ? (
            <button type="button" data-testid="show-all" onClick={() => setShowAll(true)} className={BTN_TEXT}>
              Show all {count(rows.length)}
            </button>
          ) : (
            paged.pages > 1 && (
              <div className="flex gap-2">
                <button
                  type="button"
                  data-testid="page-prev"
                  disabled={paged.page <= 0}
                  onClick={() => goTo(paged.page - 1)}
                  className={BTN_SECONDARY}
                >
                  Previous
                </button>
                <button
                  type="button"
                  data-testid="page-next"
                  disabled={paged.page >= paged.pages - 1}
                  onClick={() => goTo(paged.page + 1)}
                  className={BTN_SECONDARY}
                >
                  Next
                </button>
              </div>
            )
          )}
        </div>
      )}
    </div>
  )
}

// ── A stored table, as it is ────────────────────────────────────────────────

function StoredTableView({ table }: { table: FixedCopy }) {
  const [showAll, setShowAll] = React.useState(false)
  if (table.headers.length === 0) {
    return <p className="m-0 text-ink-2">Nothing is stored in this list.</p>
  }
  const visible = showAll ? table.rows : table.rows.slice(0, STORED_FIRST_ROWS)
  return (
    <div data-testid="stored-table-box" className="min-w-0 overflow-hidden rounded-[20px] border border-border">
      <div className="relative overflow-x-auto">
        <table
          data-testid="stored-table"
          aria-live="off"
          style={{ minWidth: Math.max(560, table.headers.length * 150) }}
          className="w-full border-separate border-spacing-0 text-left"
        >
          <thead>
            <tr>
              {table.headers.map((h, i) => (
                <th key={i} scope="col" className={`${i === 0 ? `${STICKY} bg-background ` : ""}${HEAD} whitespace-nowrap`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((cells, r) => (
              <tr key={r}>
                {table.headers.map((_, c) => (
                  <td
                    key={c}
                    className={`${c === 0 ? `${STICKY} font-semibold ` : ""}${CELL} h-[52px] max-w-[280px] truncate border-t border-border bg-background py-2 text-[15px] tabular-nums`}
                  >
                    {cells[c] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.rows.length > STORED_FIRST_ROWS && !showAll && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-2 text-ink-2 tabular-nums">
          <p data-testid="showing-line" className="m-0">
            {showingLine(STORED_FIRST_ROWS, table.rows.length)}
          </p>
          <button type="button" data-testid="show-all" onClick={() => setShowAll(true)} className={BTN_TEXT}>
            Show all {count(table.rows.length)}
          </button>
        </div>
      )}
    </div>
  )
}

// ── Messages ────────────────────────────────────────────────────────────────

const MESSAGES = {
  unclear: "I couldn't turn that into a report. Try other words, or build one by hand.",
  limit: "You've used this month's Scout questions. The suggestions and “Build one by hand” still work.",
  busy: "Give it a moment, then ask again.",
  unavailable: "Couldn't ask Scout just now.",
  gone: "That report is no longer here.",
} as const

// ── The answer area ─────────────────────────────────────────────────────────

export function ReportView(props: ReportViewProps) {
  const { shown, edited, home, onRetry, onRetryTable, onChange, onSave, onSaveChanges, onShare, onExport } = props
  const { onUndo, onOpenPerson, onAskScout, onBuild } = props

  // Focus goes to Scout's sentence (or the message that stands in for it) when an answer arrives.
  const focusRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (shown.kind !== "loading") focusRef.current?.focus()
  }, [shown.kind])

  const words = React.useMemo(() => reportWords(home), [home])

  if (shown.kind === "loading") return <AnswerLoading />

  if (shown.kind === "failed") {
    return (
      <div ref={focusRef} tabIndex={-1} className="outline-none">
        <TryAgain onRetry={onRetry} testId="answer-error" />
      </div>
    )
  }

  if (shown.kind === "not_a_list") {
    return (
      <div data-testid="answer-message" className="flex flex-col gap-3">
        <div ref={focusRef} tabIndex={-1} className="outline-none">
          <p className="m-0 max-w-[62ch] text-lg">I can list people here. For totals and trends, ask Scout.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" data-testid="ask-scout" onClick={onAskScout} className={BTN_SECONDARY}>
            Ask Scout
          </button>
          {shown.aboutCampaign && (
            <Link prefetch={false} href="/dashboard/campaigns" data-testid="see-campaigns" className={BTN_TEXT}>
              See Campaigns
            </Link>
          )}
        </div>
      </div>
    )
  }

  if (shown.kind === "message") {
    return (
      <div data-testid="answer-message" className="flex flex-col gap-3">
        <div ref={focusRef} tabIndex={-1} className="outline-none">
          <p className="m-0 max-w-[62ch] text-lg">{MESSAGES[shown.message]}</p>
        </div>
        {shown.message === "unclear" && (
          <div>
            <button type="button" data-testid="build-by-hand-message" onClick={onBuild} className={BTN_SECONDARY}>
              Build one by hand
            </button>
          </div>
        )}
      </div>
    )
  }

  const teamed = home.teamSize >= 2

  if (shown.kind === "stored") {
    const { item, table } = shown
    const canShare = teamed && item.canManage
    return (
      <div data-testid="answer-stored" className="flex flex-col gap-4">
        <div ref={focusRef} tabIndex={-1} className="flex flex-col gap-1 outline-none">
          <h2 className="m-0 text-xl/7 font-bold">{item.title}</h2>
          <p data-testid="fixed-copy-line" className="m-0 text-ink-2 tabular-nums">
            {fixedCopyLine(item.kind === "list" ? "list" : "copy", item.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canShare && (
            <button type="button" data-testid="share-report" onClick={onShare} className={BTN_SECONDARY}>
              Share
            </button>
          )}
          <button
            type="button"
            data-testid="export-report"
            onClick={onExport}
            disabled={table.status !== "ready"}
            className={BTN_SECONDARY}
          >
            Export
          </button>
        </div>
        {table.status === "loading" && <AnswerLoading />}
        {table.status === "failed" && <TryAgain onRetry={onRetryTable} testId="answer-error" />}
        {table.status === "ready" && <StoredTableView table={table.table} />}
      </div>
    )
  }

  // A live answer.
  const { answer, saved, justSaved, saving } = shown
  const { sentence, total, note } = answerSentence(answer, words.lookups, words.resolve)
  const understood = understoodLine(answer.criteria, words.lookups, words.resolve)
  const firstGave = answer.criteria.conditions.find((c) => c.kind === "gave")
  const windowHeading =
    firstGave && firstGave.kind === "gave" ? periodPhrase(firstGave.period, words.lookups.clock, words.resolve).heading : "Gave"
  const canShare = teamed && saved !== null && saved.canManage

  return (
    <div data-testid="answer-live" className="flex flex-col gap-4">
      <div ref={focusRef} tabIndex={-1} className="flex flex-col gap-2 outline-none">
        <ScoutLine dot size="summary" data-testid="scout-sentence">
          {total ? `${sentence} ${total}` : sentence}
        </ScoutLine>
        {note && (
          <p data-testid="incomplete-note" className="m-0 max-w-[62ch] text-ink-2">
            {note}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-2">
        <p data-testid="understood-line" className="m-0 text-ink-2">
          {understood}
        </p>
        <button type="button" data-testid="change-conditions" onClick={onChange} className={BTN_TEXT}>
          Change
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {saved === null && (
          <button type="button" data-testid="save-report" disabled={saving} onClick={onSave} className={BTN_PRIMARY}>
            {saving ? "Saving…" : "Save this report"}
          </button>
        )}
        {saved !== null && edited && saved.canManage && (
          <button type="button" data-testid="save-changes" disabled={saving} onClick={onSaveChanges} className={BTN_PRIMARY}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        )}
        {saved !== null && edited && !saved.canManage && (
          <button type="button" data-testid="save-as-new" disabled={saving} onClick={onSave} className={BTN_PRIMARY}>
            {saving ? "Saving…" : "Save as a new report"}
          </button>
        )}
        {canShare && (
          <button type="button" data-testid="share-report" onClick={onShare} className={BTN_SECONDARY}>
            Share
          </button>
        )}
        <button type="button" data-testid="export-report" onClick={onExport} className={BTN_SECONDARY}>
          Export
        </button>
      </div>

      {justSaved !== null && (
        <p
          data-testid="saved-line"
          className="m-0 flex flex-wrap items-center gap-x-2 rounded-xl bg-green-soft px-4 py-1 font-semibold text-green"
        >
          <Check aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={1.5} />
          <span>Saved as “{saved?.title ?? justSaved}”. It updates itself as gifts arrive.</span>
          <button type="button" data-testid="undo-save" onClick={onUndo} className={BTN_TEXT}>
            Undo
          </button>
        </p>
      )}

      {answer.rows.length > 0 && (
        <AnswerTable
          rows={answer.rows}
          hasWindow={answer.window !== null}
          windowHeading={windowHeading}
          showOwner={teamed}
          home={home}
          onOpenPerson={onOpenPerson}
        />
      )}
    </div>
  )
}
