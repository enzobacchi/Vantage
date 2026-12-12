"use client"

import * as React from "react"
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  RotateCcw,
  Upload,
  X,
} from "lucide-react"
import { toast } from "sonner"

import {
  getImportLabels,
  importDonationsFromCSV,
  importDonorsFromCSV,
} from "@/app/actions/import"
import {
  getCustomFieldDefinitions,
  type CustomFieldDefinition,
} from "@/app/actions/custom-fields"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { viewHref } from "@/lib/app-shell"
import { msUntilSafeToResend, splitIntoBatches } from "@/lib/import/batches"
import {
  autoMapColumns,
  fieldsFor,
  hasRequiredColumns,
  requiredHint,
  SKIP_VALUE,
  type ColumnMap,
  type ImportField,
  type ImportMode,
} from "@/lib/import/columns"
import { decodeFile, readTable } from "@/lib/import/file"
import {
  labelsOverLimit,
  MAX_NEW_LABELS,
  newLabels,
  type LabelOption,
  type LabelType,
} from "@/lib/import/plan"
import {
  FIRST_DATA_ROW,
  readDonorRows,
  readGiftRows,
  type DonorRow,
  type GiftRow,
  type RowProblem,
} from "@/lib/import/rows"
import {
  EMPTY_FILE,
  fileProblem,
  leftOut,
  limitLine,
  newLabelsLine,
  problemsCsv,
  progressLine,
  resultLines,
  reviewLines,
  startLabel,
  stoppedLine,
  WAITING_TO_RESEND,
  tooManyLabelsText,
  UNREADABLE_FILE,
} from "@/lib/import/words"

// ---------------------------------------------------------------------------
// How a file is sent
// ---------------------------------------------------------------------------
//
// A file never goes to the server whole (Next.js refuses a request over 1 MB, and a
// request has a time limit). The rows go a batch at a time. A batch is safe to send
// twice (see app/actions/import.ts), which is what makes "Try again" safe.

// A donors batch also looks addresses up for the map, so it is the smaller one.
const DONOR_BATCH_ROWS = 200
const GIFT_BATCH_ROWS = 500
const BATCH_BYTES = 400_000
// A batch that fails is sent once more on its own before the import stops.
const SHOWN_PROBLEMS = 5
const PREVIEW_ROWS = 20

type Step = "upload" | "map" | "review"
type NewLabel = { type: LabelType; name: string }

type Queue =
  | { mode: "donors"; batches: DonorRow[][] }
  | { mode: "donations"; batches: GiftRow[][] }

/** What the batches sent so far have done. Lives in a ref: it is only read when the run ends. */
interface Tally {
  queue: Queue
  /** The next batch to send. */
  next: number
  /** Problems found in the browser before anything was sent. */
  found: RowProblem[]
  created: Set<string>
  updated: Set<string>
  giftsAdded: number
  problems: RowProblem[]
  planMaxDonors: number | null
  labelsAdded: NewLabel[]
}

interface Outcome {
  lines: string[]
  /** Every row that did not come in whole, for the list and the file. */
  problems: RowProblem[]
  /** Rows the plan's donor limit cost, and the limit. */
  limit: { rows: number; max: number } | null
  labelsAdded: NewLabel[]
  leftSomethingOut: boolean
}

type Run =
  | { status: "idle" }
  | { status: "running"; done: number; total: number; /** Holding off before sending a lost batch again. */ waiting?: boolean }
  | { status: "stopped"; done: number; total: number; reason: string | null }
  | { status: "done"; outcome: Outcome }

type BatchResult = { kind: "ok" } | { kind: "failed" } | { kind: "refused"; message: string }

/** Today in the browser's own time zone, as YYYY-MM-DD. */
function localToday(): string {
  const now = new Date()
  const two = (n: number) => String(n).padStart(2, "0")
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

const isBlank = (line: readonly string[]) => !line.some((cell) => (cell ?? "").trim() !== "")
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function download(fileName: string, text: string) {
  // The byte-order mark makes Excel read accented letters correctly.
  const url = URL.createObjectURL(new Blob(["﻿", text], { type: "text/csv;charset=utf-8" }))
  const a = document.createElement("a")
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function leftOutFileName(fileName: string): string {
  return `${fileName.replace(/\.csv$/i, "")}-not-brought-in.csv`
}

function outcomeOf(t: Tally): Outcome {
  const problems = [...t.found, ...t.problems]
  const out = leftOut(problems)
  const already = new Set(t.problems.filter((p) => p.kind === "already").map((p) => p.row))
  const overLimit = new Set(problems.filter((p) => p.kind === "limit").map((p) => p.row))
  return {
    lines: resultLines({
      peopleAdded: t.created.size,
      // Someone added by one batch and touched again by a later one was added, not updated.
      peopleUpdated: [...t.updated].filter((id) => !t.created.has(id)).length,
      giftsAdded: t.giftsAdded,
      giftsAlready: already.size,
      rowsLeftOut: out.rows,
      giftsLeftOut: out.gifts,
    }),
    problems,
    limit: overLimit.size > 0 && t.planMaxDonors !== null ? { rows: overLimit.size, max: t.planMaxDonors } : null,
    labelsAdded: t.labelsAdded,
    leftSomethingOut: out.rows + out.gifts > 0,
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function CSVImportWizard({
  onBusyChange,
}: {
  /** Told when an import starts and stops sending, so the page around it can keep itself open. */
  onBusyChange?: (busy: boolean) => void
} = {}) {
  const [step, setStep] = React.useState<Step>("upload")
  const [mode, setMode] = React.useState<ImportMode>("donors")
  const [file, setFile] = React.useState<File | null>(null)
  const [csvHeaders, setCsvHeaders] = React.useState<string[]>([])
  // Every line under the header, blank ones included: line i is spreadsheet row i + 2.
  const [cells, setCells] = React.useState<string[][]>([])
  const [columnMap, setColumnMap] = React.useState<ColumnMap>({})
  const [run, setRun] = React.useState<Run>({ status: "idle" })
  const [dragActive, setDragActive] = React.useState(false)
  const [customFieldDefs, setCustomFieldDefs] = React.useState<CustomFieldDefinition[]>([])
  const [labels, setLabels] = React.useState<LabelOption[] | null>(null)

  const tally = React.useRef<Tally | null>(null)
  const alive = React.useRef(true)
  const retryButton = React.useRef<HTMLButtonElement>(null)
  // When the last request the browser lost touch with was sent. It may still be saving its rows,
  // so nothing is sent again until it has had time to finish (msUntilSafeToResend).
  const lostAt = React.useRef<number | null>(null)

  const running = run.status === "running"

  React.useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  React.useEffect(() => {
    getCustomFieldDefinitions().then(setCustomFieldDefs).catch(() => {})
  }, [])

  // The organisation's funds, campaigns and categories, so the review can say which names are new.
  React.useEffect(() => {
    if (step !== "review" || mode !== "donations") return
    let current = true
    getImportLabels()
      .then((options) => {
        if (current) setLabels(options)
      })
      .catch(() => {
        if (current) setLabels(null)
      })
    return () => {
      current = false
    }
  }, [step, mode])

  React.useEffect(() => {
    onBusyChange?.(running)
  }, [running, onBusyChange])

  // Leaving the page mid-import stops it partway: ask first.
  React.useEffect(() => {
    if (!running) return
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", ask)
    return () => window.removeEventListener("beforeunload", ask)
  }, [running])

  React.useEffect(() => {
    if (run.status === "stopped") retryButton.current?.focus()
  }, [run.status])

  // Org-defined custom fields are mappable in donors mode as "cf:<key>"
  const activeFields = React.useMemo<readonly ImportField[]>(() => {
    const base = fieldsFor(mode)
    if (mode !== "donors" || customFieldDefs.length === 0) return base
    return [...base, ...customFieldDefs.map((d) => ({ value: `cf:${d.key}`, label: d.label }))]
  }, [mode, customFieldDefs])

  // --- Step 1: Upload ---
  async function handleFile(f: File) {
    const problem = fileProblem(f.name)
    if (problem) {
      toast.error(problem)
      return
    }
    let table: ReturnType<typeof readTable>
    try {
      table = readTable(decodeFile(new Uint8Array(await f.arrayBuffer())))
    } catch {
      toast.error(UNREADABLE_FILE)
      return
    }
    if (!table) {
      toast.error(EMPTY_FILE)
      return
    }
    setCsvHeaders(table.headers)
    setCells(table.cells)
    setFile(f)
    setColumnMap(autoMapColumns(table.headers, mode, customFieldDefs))
    setStep("map")
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragActive(false)
    const f = e.dataTransfer.files?.[0]
    if (f) void handleFile(f)
  }

  function onFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    // Cleared so choosing the same file again (after fixing it) is still a change.
    e.target.value = ""
    if (f) void handleFile(f)
  }

  // --- Step 2: Map ---
  function updateMapping(colIndex: number, fieldValue: string) {
    setColumnMap((prev) => {
      const next = { ...prev }
      if (fieldValue === SKIP_VALUE) {
        delete next[colIndex]
      } else {
        // Remove any other column mapped to this field
        for (const [key, val] of Object.entries(next)) {
          if (val === fieldValue && Number(key) !== colIndex) {
            delete next[Number(key)]
          }
        }
        next[colIndex] = fieldValue
      }
      return next
    })
  }

  const mappedFields = new Set(Object.values(columnMap))
  const hasRequiredFields = hasRequiredColumns(mode, columnMap)
  const filledRows = React.useMemo(() => cells.filter((line) => !isBlank(line)).length, [cells])

  // --- Step 3: Review & Import ---
  // One reading of the file, used for the numbers on screen and for what is sent.
  const read = React.useMemo(() => {
    if (step !== "review") return null
    const today = localToday()
    return mode === "donors"
      ? { mode: "donors" as const, ...readDonorRows(cells, columnMap, today) }
      : { mode: "donations" as const, ...readGiftRows(cells, columnMap, today) }
  }, [step, mode, cells, columnMap])

  const freshLabels = React.useMemo<NewLabel[]>(
    () => (read?.mode === "donations" && labels ? newLabels(read.rows, labels) : []),
    [read, labels]
  )
  const tooManyOf = labelsOverLimit(freshLabels)

  async function sendBatch(t: Tally, index: number): Promise<BatchResult> {
    const sentAt = Date.now()
    try {
      if (t.queue.mode === "donors") {
        const res = await importDonorsFromCSV(t.queue.batches[index])
        lostAt.current = null
        if (!res.ok) return { kind: "refused", message: res.message }
        for (const id of res.createdIds) t.created.add(id)
        for (const id of res.updatedIds) t.updated.add(id)
        t.giftsAdded += res.giftsAdded
        t.problems.push(...res.problems)
        t.planMaxDonors = res.planMaxDonors
      } else {
        const res = await importDonationsFromCSV(t.queue.batches[index])
        lostAt.current = null
        if (!res.ok) return { kind: "refused", message: res.message }
        t.giftsAdded += res.giftsAdded
        t.problems.push(...res.problems)
        t.labelsAdded.push(...res.labelsAdded)
      }
      return { kind: "ok" }
    } catch {
      lostAt.current = sentAt
      return { kind: "failed" }
    }
  }

  /** Waits, if a request was lost, until it is safe to send again. False if the run is gone by then. */
  async function holdUntilSafe(t: Tally, done: number, total: number): Promise<boolean> {
    const ms = msUntilSafeToResend(lostAt.current, Date.now())
    if (ms === 0) return true
    setRun({ status: "running", done, total, waiting: true })
    await wait(ms)
    if (!alive.current || tally.current !== t) return false
    setRun({ status: "running", done, total })
    return true
  }

  /**
   * Send every batch from the tally's next one on. A batch whose request is lost is sent once
   * more, after the wait; a second loss, or a refusal, stops the run where it is.
   */
  async function send() {
    const t = tally.current
    if (!t) return
    const sizes = t.queue.batches.map((batch) => batch.length)
    const total = sizes.reduce((sum, n) => sum + n, 0)
    let done = sizes.slice(0, t.next).reduce((sum, n) => sum + n, 0)
    setRun({ status: "running", done, total })

    while (t.next < sizes.length) {
      if (!(await holdUntilSafe(t, done, total))) return
      let result = await sendBatch(t, t.next)
      if (result.kind === "failed") {
        if (!(await holdUntilSafe(t, done, total))) return
        result = await sendBatch(t, t.next)
      }
      if (!alive.current || tally.current !== t) return
      if (result.kind !== "ok") {
        setRun({ status: "stopped", done, total, reason: result.kind === "refused" ? result.message : null })
        return
      }
      done += sizes[t.next]
      t.next++
      setRun({ status: "running", done, total })
    }

    const outcome = outcomeOf(t)
    setRun({ status: "done", outcome })
    const description = outcome.lines.join(" · ")
    if (outcome.leftSomethingOut) toast.warning("Import finished, with some rows left out", { description, duration: 10_000 })
    else toast.success("Import finished", { description })
  }

  function start() {
    if (!read || read.rows.length === 0) return
    tally.current = {
      queue:
        read.mode === "donors"
          ? { mode: "donors", batches: splitIntoBatches(read.rows, DONOR_BATCH_ROWS, BATCH_BYTES) }
          : { mode: "donations", batches: splitIntoBatches(read.rows, GIFT_BATCH_ROWS, BATCH_BYTES) },
      next: 0,
      found: read.problems,
      created: new Set(),
      updated: new Set(),
      giftsAdded: 0,
      problems: [],
      planMaxDonors: null,
      labelsAdded: [],
    }
    void send()
  }

  function backToColumns() {
    // Whatever was saved stays saved; bringing the file in again adds nothing twice.
    tally.current = null
    setRun({ status: "idle" })
    setStep("map")
  }

  function reset() {
    tally.current = null
    setStep("upload")
    setFile(null)
    setCsvHeaders([])
    setCells([])
    setColumnMap({})
    setLabels(null)
    setRun({ status: "idle" })
  }

  function downloadProblems(problems: readonly RowProblem[]) {
    download(leftOutFileName(file?.name ?? "import.csv"), problemsCsv(csvHeaders, cells, problems))
  }

  // --- Render ---
  if (run.status === "done") {
    return (
      <ImportResults
        mode={mode}
        outcome={run.outcome}
        onDownload={() => downloadProblems(run.outcome.problems)}
        onReset={reset}
      />
    )
  }

  const mappedColumns = Object.entries(columnMap)
    .map(([column, field]) => ({ column: Number(column), field }))
    .sort((a, b) => a.column - b.column)
  const review = read ? reviewLines(mode, read.counts, read.problems) : null
  const labelsNote = tooManyOf ? null : newLabelsLine(freshLabels, "before")

  return (
    <div className="space-y-6">
      {/* Step indicator */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <StepIndicator label="Upload" active={step === "upload"} done={step !== "upload"} number={1} />
        <ChevronSep />
        <StepIndicator label="Map Columns" active={step === "map"} done={step === "review"} number={2} />
        <ChevronSep />
        <StepIndicator label="Review & Import" active={step === "review"} done={false} number={3} />
      </div>

      {/* Step 1: Upload */}
      {step === "upload" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileSpreadsheet className="size-5" strokeWidth={1.5} />
              Upload CSV
            </CardTitle>
            <CardDescription>
              {mode === "donors"
                ? "Upload a CSV file with your donor data. The first row should contain column headers."
                : "Upload a CSV with one row per donation. Each row is matched to an existing donor by External ID, Email, or Name — donors are not created in this mode."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                aria-pressed={mode === "donors"}
                onClick={() => setMode("donors")}
                className={`rounded-lg border p-3 text-left transition-colors ${
                  mode === "donors"
                    ? "border-foreground bg-accent"
                    : "border-border hover:bg-accent"
                }`}
              >
                <p className="text-sm font-medium">Donors</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Import or update donors, optionally with one donation per row
                </p>
              </button>
              <button
                type="button"
                aria-pressed={mode === "donations"}
                onClick={() => setMode("donations")}
                className={`rounded-lg border p-3 text-left transition-colors ${
                  mode === "donations"
                    ? "border-foreground bg-accent"
                    : "border-border hover:bg-accent"
                }`}
              >
                <p className="text-sm font-medium">Donations history</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Import full gift history — one row per donation, matched to existing donors
                </p>
              </button>
            </div>
            <div
              className={`relative flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-12 transition-colors ${
                dragActive
                  ? "border-primary bg-primary/5"
                  : "border-muted-foreground/25 hover:border-muted-foreground/50"
              }`}
              onDragOver={(e) => {
                e.preventDefault()
                setDragActive(true)
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={onDrop}
            >
              <Upload
                className="size-10 text-muted-foreground/50 mb-4"
                strokeWidth={1.5}
              />
              <p className="text-sm font-medium mb-1">
                Drag and drop your CSV file here
              </p>
              <p className="text-xs text-muted-foreground mb-4">or</p>
              <Button variant="outline" asChild>
                <label className="cursor-pointer">
                  Browse Files
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="sr-only"
                    onChange={onFileSelect}
                  />
                </label>
              </Button>
              <p className="mt-4 text-center text-xs text-muted-foreground">
                Amounts like $1,234.56 and dates like 3/15/2024 are read as they are.
                From Excel, choose File, Save As, CSV first.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 2: Map Columns */}
      {step === "map" && (
        <Card>
          <CardHeader>
            <CardTitle>Map Columns</CardTitle>
            <CardDescription>
              Match each CSV column to a donor field. Columns marked &quot;Skip&quot; won&apos;t be imported.
              {file && (
                <span className="ml-2 text-foreground font-medium">
                  {file.name} ({filledRows.toLocaleString("en-US")} rows)
                </span>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {!hasRequiredFields && (
              <Alert variant="destructive">
                <AlertCircle className="size-4" strokeWidth={1.5} />
                <AlertDescription>{requiredHint(mode)}</AlertDescription>
              </Alert>
            )}

            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[200px]">CSV Column</TableHead>
                    <TableHead className="w-[200px]">Maps To</TableHead>
                    <TableHead>Sample Values</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {csvHeaders.map((header, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium">{header}</TableCell>
                      <TableCell>
                        <Select
                          value={columnMap[i] ?? SKIP_VALUE}
                          onValueChange={(v) => updateMapping(i, v)}
                        >
                          <SelectTrigger className="w-[180px]" aria-label={`${header} maps to`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={SKIP_VALUE}>
                              <span className="text-muted-foreground">Skip</span>
                            </SelectItem>
                            {activeFields.map((f) => (
                              <SelectItem
                                key={f.value}
                                value={f.value}
                                disabled={
                                  mappedFields.has(f.value) &&
                                  columnMap[i] !== f.value
                                }
                              >
                                {f.label}
                                {f.required && " *"}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="text-muted-foreground text-xs max-w-[300px] truncate">
                        {cells
                          .filter((line) => (line[i] ?? "").trim() !== "")
                          .slice(0, 3)
                          .map((line) => line[i])
                          .join(" · ")}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="flex justify-between">
              <Button variant="outline" onClick={() => setStep("upload")}>
                <ArrowLeft className="size-4 mr-2" strokeWidth={1.5} />
                Back
              </Button>
              <Button
                onClick={() => setStep("review")}
                disabled={!hasRequiredFields}
              >
                Review
                <ArrowRight className="size-4 ml-2" strokeWidth={1.5} />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 3: Review & Import */}
      {step === "review" && read && review && (
        <Card>
          <CardHeader>
            <CardTitle>Review & Import</CardTitle>
            <CardDescription>
              {file?.name} · {read.counts.rows.toLocaleString("en-US")}{" "}
              {read.counts.rows === 1 ? "row" : "rows"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <p className="text-base font-medium" data-testid="import-summary">
              {review.summary}
            </p>

            {review.warning && (
              <Alert>
                <AlertCircle className="size-4" strokeWidth={1.5} />
                <AlertDescription>
                  <p className="font-medium text-foreground" data-testid="import-warning">
                    {review.warning}
                  </p>
                  <ProblemList problems={read.problems} />
                  <DownloadLink onClick={() => downloadProblems(read.problems)} />
                </AlertDescription>
              </Alert>
            )}

            {labelsNote && (
              <Alert>
                <Info className="size-4" strokeWidth={1.5} />
                <AlertDescription>{labelsNote}</AlertDescription>
              </Alert>
            )}

            {tooManyOf && (
              <Alert variant="destructive">
                <AlertCircle className="size-4" strokeWidth={1.5} />
                <AlertDescription>{tooManyLabelsText(tooManyOf, MAX_NEW_LABELS)}</AlertDescription>
              </Alert>
            )}

            {/* Data preview table */}
            <div className="rounded-md border max-h-[400px] overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">Row</TableHead>
                    {mappedColumns.map(({ column, field }) => (
                      <TableHead key={column}>
                        {activeFields.find((f) => f.value === field)?.label ?? field}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cells
                    .map((line, i) => ({ line, row: i + FIRST_DATA_ROW }))
                    .filter(({ line }) => !isBlank(line))
                    .slice(0, PREVIEW_ROWS)
                    .map(({ line, row }) => (
                      <TableRow key={row}>
                        <TableCell className="text-muted-foreground text-xs tabular-nums">
                          {row}
                        </TableCell>
                        {mappedColumns.map(({ column }) => (
                          <TableCell key={column} className="text-sm max-w-[200px] truncate">
                            {(line[column] ?? "").trim() || (
                              <span className="text-muted-foreground/40">—</span>
                            )}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  {read.counts.rows > PREVIEW_ROWS && (
                    <TableRow>
                      <TableCell
                        colSpan={mappedColumns.length + 1}
                        className="text-center text-xs text-muted-foreground py-3"
                      >
                        ...and {(read.counts.rows - PREVIEW_ROWS).toLocaleString("en-US")} more rows
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>

            {run.status === "running" && (
              <div className="space-y-2">
                <Progress
                  value={run.total > 0 ? Math.round((run.done / run.total) * 100) : 0}
                  aria-label="Import progress"
                />
                <p role="status" aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
                  {run.waiting ? WAITING_TO_RESEND : `${progressLine(run.done, run.total)} Keep this page open.`}
                </p>
              </div>
            )}

            {run.status === "stopped" && (
              <Alert variant="destructive">
                <AlertCircle className="size-4" strokeWidth={1.5} />
                <AlertDescription>
                  {run.reason && <p className="font-medium">{run.reason}</p>}
                  <p>{stoppedLine(run.done, run.total)}</p>
                </AlertDescription>
              </Alert>
            )}

            <div className="flex justify-between">
              <Button variant="outline" onClick={backToColumns} disabled={running}>
                <ArrowLeft className="size-4 mr-2" strokeWidth={1.5} />
                Back
              </Button>
              {run.status === "stopped" ? (
                <Button ref={retryButton} onClick={() => void send()}>
                  <RotateCcw className="size-4 mr-2" strokeWidth={1.5} />
                  Try again
                </Button>
              ) : (
                <Button
                  onClick={start}
                  disabled={running || read.rows.length === 0 || tooManyOf !== null}
                >
                  {running ? (
                    <>
                      <Spinner className="mr-2 size-4" />
                      Bringing in…
                    </>
                  ) : (
                    <>
                      <Upload className="size-4 mr-2" strokeWidth={1.5} />
                      {startLabel(mode, read.counts)}
                    </>
                  )}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function ImportResults({
  mode,
  outcome,
  onDownload,
  onReset,
}: {
  mode: ImportMode
  outcome: Outcome
  onDownload: () => void
  onReset: () => void
}) {
  const heading = React.useRef<HTMLDivElement>(null)
  // The screen changed under the person: put them at the top of what happened.
  React.useEffect(() => {
    heading.current?.focus()
  }, [])

  const labelsNote = newLabelsLine(outcome.labelsAdded, "after")
  // Gifts that were already here are in the file but need no list on screen.
  const shown = outcome.problems.filter((p) => p.kind !== "already")

  return (
    <Card>
      <CardHeader>
        <CardTitle ref={heading} tabIndex={-1} className="flex items-center gap-2 outline-none">
          <CheckCircle2 className="size-5 text-success-500" strokeWidth={1.5} />
          Import finished
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="space-y-1 text-base" data-testid="import-result">
          {outcome.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>

        {labelsNote && <p className="text-sm text-muted-foreground">{labelsNote}</p>}

        {outcome.limit && (
          <Alert>
            <AlertCircle className="size-4" strokeWidth={1.5} />
            <AlertDescription>
              <p>{limitLine(outcome.limit.rows, outcome.limit.max)}</p>
              <a href="/settings?tab=billing" className="underline underline-offset-4">
                See plans
              </a>
            </AlertDescription>
          </Alert>
        )}

        {outcome.problems.length > 0 && (
          <Alert>
            <AlertCircle className="size-4" strokeWidth={1.5} />
            <AlertDescription>
              {shown.length > 0 ? (
                <>
                  <p className="font-medium text-foreground">
                    Fix these rows in your file, then bring it in again. Nothing will be added twice.
                  </p>
                  <ProblemList problems={shown} />
                </>
              ) : (
                <p>Rows that were already in Vantage were left as they are.</p>
              )}
              <DownloadLink onClick={onDownload} />
            </AlertDescription>
          </Alert>
        )}

        <div className="flex flex-wrap gap-3">
          <Button variant="outline" onClick={onReset}>
            <X className="size-4 mr-2" strokeWidth={1.5} />
            Import Another File
          </Button>
          <Button asChild>
            {mode === "donors" ? (
              <a href={viewHref("donor-crm")}>View Donors</a>
            ) : (
              <a href={viewHref("donations")}>View Donations</a>
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

/** The first few rows that did not come in, each with its reason. The file has them all. */
function ProblemList({ problems }: { problems: readonly RowProblem[] }) {
  const sorted = [...problems].sort((a, b) => a.row - b.row)
  return (
    <ul className="mt-1 list-disc list-inside text-xs">
      {sorted.slice(0, SHOWN_PROBLEMS).map((p, i) => (
        <li key={i}>
          Row {p.row}: {p.message}
        </li>
      ))}
      {sorted.length > SHOWN_PROBLEMS && (
        <li>...and {(sorted.length - SHOWN_PROBLEMS).toLocaleString("en-US")} more, all in the file below</li>
      )}
    </ul>
  )
}

function DownloadLink({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="outline" size="sm" className="mt-3" onClick={onClick}>
      <Download className="size-4 mr-2" strokeWidth={1.5} />
      Download these rows
    </Button>
  )
}

function StepIndicator({
  label,
  active,
  done,
  number,
}: {
  label: string
  active: boolean
  done: boolean
  number: number
}) {
  return (
    <div className={`flex items-center gap-1.5 ${active ? "text-foreground font-medium" : ""}`}>
      <span
        className={`flex size-6 items-center justify-center rounded-full text-xs font-medium ${
          done
            ? "bg-success-500 text-white"
            : active
              ? "bg-foreground text-background"
              : "bg-muted text-muted-foreground"
        }`}
      >
        {done ? "✓" : number}
      </span>
      <span>{label}</span>
    </div>
  )
}

function ChevronSep() {
  return (
    <ArrowRight className="size-3 text-muted-foreground/50" strokeWidth={1.5} />
  )
}
