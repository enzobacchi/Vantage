"use client"

import * as React from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { MoreHorizontal } from "lucide-react"
import { toast } from "sonner"

import {
  askReportV2,
  getReportsV2,
  openReportV2,
  runReportV2,
  saveReportV2,
  updateReportCriteriaV2,
} from "@/app/actions/reports-v2"
import { useChatOverlay } from "@/components/chat/chat-provider"
import { useNav } from "@/components/nav-context"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { SectionError } from "@/components/v2/home/section-error"
import { BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { TemplatesSection } from "@/components/views/saved-reports/templates-tab"
import { isDonorId } from "@/lib/donors-list/format"
import { SUGGESTIONS, sameCriteria } from "@/lib/reports-v2/criteria"
import { madeByLine, parseCsv, proposedName, visibilityLabel } from "@/lib/reports-v2/results"
import {
  DEFAULT_EXPORT_COLUMNS,
  type Criteria,
  type ExportColumns,
  type FolderOption,
  type ReportListItem,
  type ReportsHome,
} from "@/lib/reports-v2/types"

import { ConditionsDialog } from "./conditions-dialog"
import {
  DeleteReportDialog,
  ExportDialog,
  MoveReportDialog,
  RemoveFolderDialog,
  RenameReportDialog,
  ShareReportDialog,
  type ExportTarget,
} from "./report-dialogs"
import { ReportView, reportWords, type Shown } from "./report-view"
import { ReportsSkeleton } from "./reports-skeleton"

const COLUMN = "mx-auto flex w-full min-w-0 max-w-[1440px] flex-col gap-7 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
const PILL =
  "relative inline-flex min-h-10 cursor-pointer items-center rounded-full border-[1.5px] px-4 text-[15px] font-semibold transition-colors duration-150 ease-out after:absolute after:inset-x-0 after:-inset-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
const OFF = "border-border-strong bg-background text-ink hover:bg-surface-2"
const ON = "border-indigo bg-indigo-soft text-indigo-text"
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
const NO_CRITERIA: Criteria = { conditions: [] }

const timeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone

type Base = { criteria: Criteria; columns: ExportColumns }
type TableFetch = { status: "ok"; table: ReturnType<typeof parseCsv> } | { status: "gone" } | { status: "error" }

/** A fixed copy's table, from the existing report route. */
async function fetchTable(id: string): Promise<TableFetch> {
  try {
    const res = await fetch(`/api/reports/${encodeURIComponent(id)}`, { cache: "no-store" })
    if (res.status === 404) return { status: "gone" }
    if (!res.ok) return { status: "error" }
    const json = (await res.json()) as { content?: unknown }
    if (typeof json.content !== "string") return { status: "error" }
    return { status: "ok", table: parseCsv(json.content) }
  } catch {
    return { status: "error" }
  }
}

// ── One saved or shared report in a list ───────────────────────────────────

interface ReportRowProps {
  item: ReportListItem
  home: ReportsHome
  shared: boolean
  open: boolean
  onOpen: (item: ReportListItem) => void
  onRename: (item: ReportListItem) => void
  onMove: (item: ReportListItem) => void
  onShare: (item: ReportListItem) => void
  onExport: (item: ReportListItem) => void
  onDelete: (item: ReportListItem) => void
}

function ReportRowItem({ item, home, shared, open, onOpen, onRename, onMove, onShare, onExport, onDelete }: ReportRowProps) {
  const teamed = home.teamSize >= 2
  const meta = [
    madeByLine(item, home.today, shared),
    !shared && teamed ? visibilityLabel(item) : null,
    item.kind !== "live" ? "Fixed copy" : null,
  ].filter((part): part is string => part !== null)

  return (
    <li
      data-testid="report-list-row"
      className={`flex min-h-[68px] items-center gap-3 border-t border-border px-5 py-2 first:border-t-0 ${open ? "bg-indigo-soft" : ""}`}
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <button
          type="button"
          data-testid="report-name"
          aria-current={open ? "true" : undefined}
          onClick={() => onOpen(item)}
          className={`${LINK_FOCUS} relative self-start text-left font-semibold text-ink after:absolute after:inset-x-0 after:-inset-y-2 after:content-['']`}
        >
          <span className="line-clamp-2 break-words">{item.title}</span>
        </button>
        <p className="m-0 mt-0.5 truncate text-sm text-ink-2 tabular-nums">{meta.join(" · ")}</p>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-testid="report-menu"
            aria-label={`More for ${item.title}`}
            className={`${LINK_FOCUS} inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-2 hover:bg-surface-2 hover:text-ink`}
          >
            <MoreHorizontal aria-hidden="true" size={18} strokeWidth={1.5} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!shared && item.canManage && (
            <DropdownMenuItem className="min-h-11" onSelect={() => onRename(item)}>
              Rename
            </DropdownMenuItem>
          )}
          {!shared && (
            <DropdownMenuItem className="min-h-11" onSelect={() => onMove(item)}>
              Move to folder
            </DropdownMenuItem>
          )}
          {!shared && teamed && item.canManage && (
            <DropdownMenuItem className="min-h-11" onSelect={() => onShare(item)}>
              Share
            </DropdownMenuItem>
          )}
          <DropdownMenuItem className="min-h-11" onSelect={() => onExport(item)}>
            Export
          </DropdownMenuItem>
          {!shared && item.canManage && (
            <DropdownMenuItem className="min-h-11 text-red focus:text-red" onSelect={() => onDelete(item)}>
              Delete
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}

// ── The page ────────────────────────────────────────────────────────────────

/** The Experience v2 Reports screen. */
export function ReportsV2() {
  const { openWithMessage } = useChatOverlay()
  const { openDonor } = useNav()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const [home, setHome] = React.useState<ReportsHome | null>(null)
  const [homeFailed, setHomeFailed] = React.useState(false)

  const [question, setQuestion] = React.useState("")
  const [asking, setAsking] = React.useState(false)
  const [shown, setShown] = React.useState<Shown | null>(null)
  const [viewKey, setViewKey] = React.useState(0)
  /** The stored conditions (and export columns) of the saved report on screen. */
  const [base, setBase] = React.useState<Base | null>(null)
  const [lastQuestion, setLastQuestion] = React.useState("")

  const [conditions, setConditions] = React.useState<{ initial: Criteria; keepSaved: boolean; key: number } | null>(null)
  const [renaming, setRenaming] = React.useState<ReportListItem | null>(null)
  const [deleting, setDeleting] = React.useState<ReportListItem | null>(null)
  const [sharing, setSharing] = React.useState<ReportListItem | null>(null)
  const [moving, setMoving] = React.useState<ReportListItem | null>(null)
  const [removingFolder, setRemovingFolder] = React.useState<FolderOption | null>(null)
  const [exporting, setExporting] = React.useState<{
    target: ExportTarget
    save: { id: string; criteria: Criteria } | null
  } | null>(null)

  const [folderId, setFolderId] = React.useState<string | null>(null)
  const [templatesOpen, setTemplatesOpen] = React.useState(false)
  const [uploading, setUploading] = React.useState(false)

  /** Every request that starts a new answer takes a number; a slower earlier one is dropped. */
  const seq = React.useRef(0)
  const homeSeq = React.useRef(0)
  const retryRef = React.useRef<() => void>(() => {})
  const fileInput = React.useRef<HTMLInputElement>(null)
  const handledArrival = React.useRef<string | null>(null)
  /** The latest openers, so a Try again can call them without a callback referring to itself. */
  const openByIdRef = React.useRef<(reportId: string) => Promise<void>>(async () => {})
  const openStoredRef = React.useRef<(item: ReportListItem, my: number) => Promise<void>>(async () => {})

  // ── Lists ─────────────────────────────────────────────────────────────────

  const loadHome = React.useCallback(async (): Promise<boolean> => {
    const id = ++homeSeq.current
    try {
      const res = await getReportsV2({ timeZone: timeZone() })
      if (id !== homeSeq.current) return true
      if (!res.ok) return false
      const next = res.data
      setHome(next)
      setHomeFailed(false)
      // The open report keeps up with renames, sharing changes and the like.
      const find = (reportId: string): ReportListItem | undefined =>
        next.saved.find((r) => r.id === reportId) ?? next.shared.find((r) => r.id === reportId)
      setShown((prev) => {
        if (prev === null) return prev
        if (prev.kind === "live" && prev.saved) {
          const item = find(prev.saved.id)
          return item ? { ...prev, saved: item } : prev
        }
        if (prev.kind === "stored") {
          const item = find(prev.item.id)
          return item ? { ...prev, item } : prev
        }
        return prev
      })
      return true
    } catch {
      return id !== homeSeq.current
    }
  }, [])

  const reloadLists = React.useCallback(async () => {
    if (!(await loadHome())) toast.error("Couldn't refresh your reports. Reload the page to see the latest.")
  }, [loadHome])

  React.useEffect(() => {
    void Promise.resolve().then(async () => {
      if (!(await loadHome())) setHomeFailed(true)
    })
    const counter = homeSeq
    return () => {
      counter.current++
    }
  }, [loadHome])

  // ── Answers ───────────────────────────────────────────────────────────────

  /** Starts a request: takes the next number and puts a skeleton in the answer area. */
  function begin(isAsk: boolean): number {
    const my = ++seq.current
    setViewKey(my)
    setAsking(isAsk)
    setShown({ kind: "loading" })
    return my
  }

  async function runCriteria(criteria: Criteria, keep: { saved: ReportListItem; base: Base } | null) {
    const my = begin(false)
    retryRef.current = () => void runCriteria(criteria, keep)
    try {
      const res = await runReportV2({ criteria, timeZone: timeZone() })
      if (my !== seq.current) return
      if (!res.ok) {
        setShown({ kind: "failed" })
        return
      }
      setBase(keep ? keep.base : null)
      setShown({ kind: "live", answer: res.data, saved: keep ? keep.saved : null, justSaved: null, saving: false })
    } catch {
      if (my === seq.current) setShown({ kind: "failed" })
    }
  }

  async function ask() {
    const text = question.trim()
    if (text === "" || asking) return
    const my = begin(true)
    setLastQuestion(text)
    retryRef.current = () => void ask()
    try {
      const res = await askReportV2({ question: text, timeZone: timeZone() })
      if (my !== seq.current) return
      setAsking(false)
      if (!res.ok) {
        if (res.reason === "limit" || res.reason === "busy" || res.reason === "unavailable") {
          setShown({ kind: "message", message: res.reason })
        } else {
          setShown({ kind: "failed" })
        }
        return
      }
      const data = res.data
      if (data.kind === "list") {
        setBase(null)
        setShown({ kind: "live", answer: data.answer, saved: null, justSaved: null, saving: false })
      } else if (data.kind === "not_a_list") {
        setShown({ kind: "not_a_list", aboutCampaign: data.aboutCampaign })
      } else {
        setShown({ kind: "message", message: "unclear" })
      }
    } catch {
      if (my === seq.current) {
        setAsking(false)
        setShown({ kind: "failed" })
      }
    }
  }

  function showSuggestion(criteria: Criteria) {
    void runCriteria(criteria, null)
  }

  const openStored = React.useCallback(
    async (item: ReportListItem, my: number) => {
      setShown({ kind: "stored", item, table: { status: "loading" } })
      retryRef.current = () => {
        const next = ++seq.current
        setViewKey(next)
        void openStoredRef.current(item, next)
      }
      const got = await fetchTable(item.id)
      if (my !== seq.current) return
      if (got.status === "gone") {
        setShown({ kind: "message", message: "gone" })
        void loadHome()
        return
      }
      setShown({
        kind: "stored",
        item,
        table: got.status === "ok" ? { status: "ready", table: got.table } : { status: "failed" },
      })
    },
    [loadHome]
  )

  const openById = React.useCallback(
    async (reportId: string) => {
      const my = ++seq.current
      setViewKey(my)
      setAsking(false)
      setShown({ kind: "loading" })
      retryRef.current = () => void openByIdRef.current(reportId)
      try {
        const res = await openReportV2({ reportId, timeZone: timeZone() })
        if (my !== seq.current) return
        if (!res.ok) {
          if (res.reason === "not_found") {
            setShown({ kind: "message", message: "gone" })
            void loadHome()
          } else {
            setShown({ kind: "failed" })
          }
          return
        }
        const data = res.data
        if (data.kind === "live") {
          setBase({ criteria: data.answer.criteria, columns: data.exportColumns })
          setShown({ kind: "live", answer: data.answer, saved: data.item, justSaved: null, saving: false })
        } else {
          setBase(null)
          await openStored(data.item, my)
        }
      } catch {
        if (my === seq.current) setShown({ kind: "failed" })
      }
    },
    [loadHome, openStored]
  )

  React.useEffect(() => {
    openByIdRef.current = openById
    openStoredRef.current = openStored
  }, [openById, openStored])

  // A link to a report (Scout's card, the map, the route planner): open it once, then clean the address.
  const reportIdFromUrl = searchParams.get("reportId")
  React.useEffect(() => {
    if (!reportIdFromUrl) {
      // The address is clean again, so the same link can be followed a second time.
      handledArrival.current = null
      return
    }
    if (pathname !== "/dashboard" || home === null) return
    if (handledArrival.current === reportIdFromUrl) return
    handledArrival.current = reportIdFromUrl
    const params = new URLSearchParams(searchParams.toString())
    params.delete("reportId")
    const q = params.toString()
    // Straight to the history, as the donors list does with ?donorId=: the router can drop a replace issued as the page arrives.
    window.history.replaceState(null, "", q ? `/dashboard?${q}` : "/dashboard?view=saved-reports")
    if (isDonorId(reportIdFromUrl)) void Promise.resolve().then(() => openById(reportIdFromUrl))
  }, [reportIdFromUrl, pathname, searchParams, home, openById])

  // ── Saving ────────────────────────────────────────────────────────────────

  /** Save this report, or Save as a new report. */
  async function save() {
    if (home === null || shown === null || shown.kind !== "live") return
    const { answer } = shown
    const words = reportWords(home)
    const title = proposedName(answer.criteria, words.lookups, words.resolve)
    const my = seq.current
    setShown({ ...shown, saving: true })
    try {
      const res = await saveReportV2({ criteria: answer.criteria, title, timeZone: timeZone() })
      if (!res.ok) {
        if (my === seq.current) setShown((prev) => (prev && prev.kind === "live" ? { ...prev, saving: false } : prev))
        toast.error("Couldn't save this report. Try again.")
        return
      }
      const item = res.data
      void reloadLists()
      if (my !== seq.current) {
        toast.success(`Saved as “${item.title}”.`)
        return
      }
      setBase({ criteria: answer.criteria, columns: DEFAULT_EXPORT_COLUMNS })
      setShown({ kind: "live", answer, saved: item, justSaved: item.title, saving: false })
    } catch {
      if (my === seq.current) setShown((prev) => (prev && prev.kind === "live" ? { ...prev, saving: false } : prev))
      toast.error("Couldn't save this report. Try again.")
    }
  }

  async function saveChanges() {
    if (shown === null || shown.kind !== "live" || shown.saved === null) return
    const { answer, saved } = shown
    const my = seq.current
    setShown({ ...shown, saving: true })
    const stop = () => {
      if (my === seq.current) setShown((prev) => (prev && prev.kind === "live" ? { ...prev, saving: false } : prev))
    }
    try {
      const res = await updateReportCriteriaV2({
        reportId: saved.id,
        criteria: answer.criteria,
        exportColumns: base?.columns,
        timeZone: timeZone(),
      })
      if (!res.ok) {
        stop()
        if (res.reason === "not_found") {
          toast("That report is no longer here.")
          void reloadLists()
        } else if (res.reason === "forbidden") {
          toast.error("Only the person who made this report can change it.")
        } else {
          toast.error("Couldn't save the changes. Try again.")
        }
        return
      }
      void reloadLists()
      toast.success(`Saved changes to “${res.data.title}”.`)
      if (my !== seq.current) return
      setBase({ criteria: answer.criteria, columns: base?.columns ?? DEFAULT_EXPORT_COLUMNS })
      setShown({ kind: "live", answer, saved: res.data, justSaved: null, saving: false })
    } catch {
      stop()
      toast.error("Couldn't save the changes. Try again.")
    }
  }

  async function undoSave() {
    if (shown === null || shown.kind !== "live" || shown.saved === null) return
    const id = shown.saved.id
    try {
      const res = await fetch(`/api/reports/${encodeURIComponent(id)}`, { method: "DELETE" })
      if (!res.ok && res.status !== 404) throw new Error("delete failed")
    } catch {
      toast.error("Couldn't undo. You can delete it from Saved reports.")
      return
    }
    setBase(null)
    setShown((prev) =>
      prev && prev.kind === "live" && prev.saved?.id === id ? { ...prev, saved: null, justSaved: null } : prev
    )
    void reloadLists()
  }

  // ── Export ────────────────────────────────────────────────────────────────

  function exportOpen() {
    if (home === null || shown === null) return
    if (shown.kind === "live") {
      const words = reportWords(home)
      const title = shown.saved?.title ?? proposedName(shown.answer.criteria, words.lookups, words.resolve)
      setExporting({
        target: {
          kind: "live",
          title,
          criteria: shown.answer.criteria,
          columns: base?.columns ?? DEFAULT_EXPORT_COLUMNS,
          today: home.today,
          reportId: shown.saved?.id,
        },
        save: shown.saved && shown.saved.canManage && base ? { id: shown.saved.id, criteria: base.criteria } : null,
      })
    } else if (shown.kind === "stored" && shown.table.status === "ready") {
      setExporting({
        target: { kind: "table", title: shown.item.title, table: shown.table.table, today: home.today },
        save: null,
      })
    }
  }

  async function exportItem(item: ReportListItem) {
    if (home === null) return
    if (item.kind === "live") {
      try {
        const res = await openReportV2({ reportId: item.id, timeZone: timeZone() })
        if (res.ok && res.data.kind === "live") {
          const data = res.data
          setExporting({
            target: {
              kind: "live",
              title: item.title,
              criteria: data.answer.criteria,
              columns: data.exportColumns,
              today: home.today,
              reportId: item.id,
            },
            save: item.canManage ? { id: item.id, criteria: data.answer.criteria } : null,
          })
          return
        }
        if (!res.ok && res.reason === "not_found") {
          toast("That report is no longer here.")
          void reloadLists()
          return
        }
      } catch {
        // Falls through to the message below.
      }
      toast.error("Couldn't open that report to export it. Try again.")
      return
    }
    const got = await fetchTable(item.id)
    if (got.status === "ok") {
      setExporting({ target: { kind: "table", title: item.title, table: got.table, today: home.today }, save: null })
    } else if (got.status === "gone") {
      toast("That report is no longer here.")
      void reloadLists()
    } else {
      toast.error("Couldn't open that report to export it. Try again.")
    }
  }

  /** The columns chosen for a saved report the viewer made are remembered, quietly. */
  function rememberColumns(columns: ExportColumns) {
    const save = exporting?.save
    if (!save) return
    void updateReportCriteriaV2({ reportId: save.id, criteria: save.criteria, exportColumns: columns, timeZone: timeZone() }).catch(
      () => undefined
    )
    setBase((prev) => (prev && shown && shown.kind === "live" && shown.saved?.id === save.id ? { ...prev, columns } : prev))
  }

  // ── Conditions ────────────────────────────────────────────────────────────

  function openConditions(keepSaved: boolean) {
    const initial = keepSaved && shown !== null && shown.kind === "live" ? shown.answer.criteria : NO_CRITERIA
    setConditions({ initial, keepSaved, key: Date.now() })
  }

  function submitConditions(criteria: Criteria) {
    const keepSaved = conditions?.keepSaved ?? false
    setConditions(null)
    const keep =
      keepSaved && shown !== null && shown.kind === "live" && shown.saved !== null && base !== null
        ? { saved: shown.saved, base }
        : null
    void runCriteria(criteria, keep)
  }

  // ── Files ─────────────────────────────────────────────────────────────────

  async function upload(file: File) {
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error("That file is over 10 MB. Try a smaller one.")
      return
    }
    setUploading(true)
    try {
      const form = new FormData()
      form.set("file", file)
      const res = await fetch("/api/reports/upload", { method: "POST", body: form })
      const json = (await res.json().catch(() => ({}))) as { error?: unknown; details?: unknown; title?: unknown }
      if (!res.ok) {
        const detail = Array.isArray(json.details) && typeof json.details[0] === "string" ? json.details[0] : null
        toast.error(detail ?? (typeof json.error === "string" ? json.error : "Couldn't add that file."))
        return
      }
      const title = typeof json.title === "string" && json.title !== "" ? json.title : file.name.replace(/\.csv$/i, "")
      toast.success(`Added “${title}” as a fixed copy.`)
      void reloadLists()
    } catch {
      toast.error("Couldn't add that file. Try again.")
    } finally {
      setUploading(false)
    }
  }

  // ── Not ready ─────────────────────────────────────────────────────────────

  if (home === null) {
    if (!homeFailed) return <ReportsSkeleton />
    return (
      <div data-testid="reports-v2" className={COLUMN}>
        <h1 className="m-0 text-[28px]/[36px] font-bold tracking-[-0.025em] md:text-[32px]/[40px]">Reports</h1>
        <SectionError
          onRetry={() => {
            setHomeFailed(false)
            void Promise.resolve().then(async () => {
              if (!(await loadHome())) setHomeFailed(true)
            })
          }}
        />
      </div>
    )
  }

  // ── The page ──────────────────────────────────────────────────────────────

  const teamed = home.teamSize >= 2
  const folder = folderId !== null ? (home.folders.find((f) => f.id === folderId) ?? null) : null
  const savedItems = folder ? home.saved.filter((r) => r.folderId === folder.id) : home.saved
  const openId =
    shown?.kind === "live" ? (shown.saved?.id ?? null) : shown?.kind === "stored" ? shown.item.id : null
  const edited =
    shown?.kind === "live" && shown.saved !== null && base !== null && !sameCriteria(shown.answer.criteria, base.criteria)

  const rowHandlers = {
    onOpen: (item: ReportListItem) => void openById(item.id),
    onRename: setRenaming,
    onMove: setMoving,
    onShare: setSharing,
    onExport: (item: ReportListItem) => void exportItem(item),
    onDelete: setDeleting,
  }

  function openedIs(id: string): boolean {
    return openId === id
  }

  return (
    <div data-testid="reports-v2" className={COLUMN}>
      <header>
        <h1 className="m-0 text-[28px]/[36px] font-bold tracking-[-0.025em] text-ink md:text-[32px]/[40px]">Reports</h1>
      </header>

      <section aria-label="Ask" className="flex flex-col">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void ask()
          }}
          className="flex flex-col gap-2"
        >
          <label htmlFor="reports-ask" className="font-semibold text-ink">
            Ask a question about your donors or giving
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex h-[52px] min-w-0 max-w-[720px] flex-1 basis-[280px] items-center rounded-2xl border-[1.5px] border-border-strong bg-background px-[18px] transition-colors duration-150 ease-out focus-within:border-indigo motion-reduce:transition-none">
              <input
                id="reports-ask"
                data-testid="ask-input"
                type="text"
                value={question}
                maxLength={300}
                autoComplete="off"
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Who gave last year-end but not yet this year?"
                className="h-11 min-w-0 flex-1 border-0 bg-transparent text-ink outline-none placeholder:text-ink-3"
              />
            </div>
            <button type="submit" data-testid="ask-button" disabled={asking} className={BTN_SECONDARY}>
              {asking ? "Asking…" : "Ask"}
            </button>
          </div>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-ink-2">Or try:</span>
          <div role="group" aria-label="Suggestions" className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                data-testid={`suggestion-${s.id}`}
                onClick={() => showSuggestion(s.criteria)}
                className={`${PILL} ${OFF}`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <button type="button" data-testid="build-by-hand" onClick={() => openConditions(false)} className={BTN_TEXT}>
            Build one by hand
          </button>
        </div>

        <div aria-live="polite" data-testid="answer-region" className={shown !== null ? "mt-7" : ""}>
          {shown !== null && (
            <ReportView
              key={viewKey}
              shown={shown}
              edited={edited}
              home={home}
              onRetry={() => retryRef.current()}
              onRetryTable={() => retryRef.current()}
              onChange={() => openConditions(true)}
              onSave={() => void save()}
              onSaveChanges={() => void saveChanges()}
              onShare={() => {
                if (shown.kind === "live" && shown.saved) setSharing(shown.saved)
                else if (shown.kind === "stored") setSharing(shown.item)
              }}
              onExport={exportOpen}
              onUndo={() => void undoSave()}
              onOpenPerson={openDonor}
              onAskScout={() => openWithMessage(lastQuestion)}
              onBuild={() => openConditions(false)}
            />
          )}
        </div>
      </section>

      <section aria-labelledby="reports-saved-heading" className="flex flex-col gap-3">
        <h2 id="reports-saved-heading" className="m-0 text-xl/7 font-bold">
          Saved reports
        </h2>
        {home.listsOk && home.folders.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Folders" className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="folder-all"
                aria-pressed={folder === null}
                onClick={() => setFolderId(null)}
                className={`${PILL} ${folder === null ? ON : OFF}`}
              >
                All
              </button>
              {home.folders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  data-testid="folder-chip"
                  aria-pressed={folder?.id === f.id}
                  onClick={() => setFolderId(f.id)}
                  className={`${PILL} ${folder?.id === f.id ? ON : OFF}`}
                >
                  {f.name}
                </button>
              ))}
            </div>
            {folder && (
              <button type="button" data-testid="remove-folder" onClick={() => setRemovingFolder(folder)} className={BTN_TEXT}>
                Remove this folder
              </button>
            )}
          </div>
        )}
        {!home.listsOk ? (
          <SectionError onRetry={() => void reloadLists()} />
        ) : savedItems.length === 0 ? (
          <div data-testid="saved-empty" className="flex flex-col gap-1 rounded-[20px] border border-border px-6 py-10 text-center">
            {folder ? (
              <p className="m-0 text-lg font-semibold">Nothing in this folder yet.</p>
            ) : (
              <>
                <p className="m-0 text-lg font-semibold">Nothing saved yet.</p>
                <p className="m-0 text-ink-2">Ask a question, or try one of the suggestions above.</p>
              </>
            )}
          </div>
        ) : (
          <ul data-testid="saved-list" className="m-0 min-w-0 list-none overflow-hidden rounded-[20px] border border-border p-0">
            {savedItems.map((item) => (
              <ReportRowItem key={item.id} item={item} home={home} shared={false} open={openedIs(item.id)} {...rowHandlers} />
            ))}
          </ul>
        )}
      </section>

      {(teamed || home.shared.length > 0) && (
        <section aria-labelledby="reports-shared-heading" className="flex flex-col gap-3">
          <h2 id="reports-shared-heading" className="m-0 text-xl/7 font-bold">
            Shared with you
          </h2>
          {!home.listsOk ? (
            <SectionError onRetry={() => void reloadLists()} />
          ) : home.shared.length === 0 ? (
            <div data-testid="shared-empty" className="rounded-[20px] border border-border px-6 py-10 text-center">
              <p className="m-0 text-ink-2">Nothing has been shared with you yet.</p>
            </div>
          ) : (
            <ul data-testid="shared-list" className="m-0 min-w-0 list-none overflow-hidden rounded-[20px] border border-border p-0">
              {home.shared.map((item) => (
                <ReportRowItem key={item.id} item={item} home={home} shared open={openedIs(item.id)} {...rowHandlers} />
              ))}
            </ul>
          )}
        </section>
      )}

      <section aria-labelledby="reports-more-heading" className="flex flex-col gap-3">
        <h2 id="reports-more-heading" className="sr-only">
          More
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="ready-made-toggle"
            aria-expanded={templatesOpen}
            aria-controls="reports-ready-made"
            onClick={() => setTemplatesOpen((v) => !v)}
            className={BTN_TEXT}
          >
            Ready-made reports
          </button>
          <button
            type="button"
            data-testid="bring-in-spreadsheet"
            disabled={uploading}
            onClick={() => fileInput.current?.click()}
            className={BTN_TEXT}
          >
            {uploading ? "Adding…" : "Bring in a spreadsheet"}
          </button>
          <input
            ref={fileInput}
            data-testid="spreadsheet-input"
            type="file"
            accept=".csv"
            tabIndex={-1}
            aria-hidden="true"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (file) void upload(file)
            }}
          />
        </div>
        {templatesOpen && (
          <div id="reports-ready-made" data-testid="ready-made" className="min-w-0">
            <TemplatesSection onSavedReport={() => void reloadLists()} />
          </div>
        )}
      </section>

      {conditions !== null && (
        <ConditionsDialog
          key={conditions.key}
          open
          onOpenChange={(open) => {
            if (!open) setConditions(null)
          }}
          initial={conditions.initial}
          home={home}
          onSubmit={submitConditions}
        />
      )}
      <RenameReportDialog
        report={renaming}
        onClose={() => setRenaming(null)}
        onDone={() => {
          setRenaming(null)
          void reloadLists()
        }}
      />
      <DeleteReportDialog
        report={deleting}
        onClose={() => setDeleting(null)}
        onDone={() => {
          const gone = deleting
          setDeleting(null)
          if (gone && openId === gone.id) {
            seq.current++
            setShown(null)
            setBase(null)
          }
          void reloadLists()
        }}
      />
      <ShareReportDialog
        report={sharing}
        team={home.team}
        viewerId={home.viewerId}
        onClose={() => setSharing(null)}
        onDone={() => {
          setSharing(null)
          void reloadLists()
        }}
      />
      <MoveReportDialog
        report={moving}
        folders={home.folders}
        onClose={() => setMoving(null)}
        onDone={() => {
          setMoving(null)
          void reloadLists()
        }}
      />
      <RemoveFolderDialog
        folder={removingFolder}
        onClose={() => setRemovingFolder(null)}
        onDone={() => {
          setRemovingFolder(null)
          setFolderId(null)
          void reloadLists()
        }}
      />
      <ExportDialog
        target={exporting?.target ?? null}
        onClose={() => setExporting(null)}
        onColumnsChosen={exporting?.save ? rememberColumns : undefined}
      />
    </div>
  )
}
