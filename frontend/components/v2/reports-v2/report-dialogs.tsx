"use client"

import * as React from "react"
import { toast } from "sonner"

import { exportReportV2 } from "@/app/actions/reports-v2"
import { createFolder, deleteFolder, moveReportToFolder } from "@/app/actions/folders"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { RadioList } from "@/components/v2/donors/bulk-dialogs"
import { Field, INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { BTN_PRIMARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { useReturnFocus } from "@/components/v2/return-focus"
import { CheckRow } from "@/components/v2/reports-v2/conditions-dialog"
import { buildCsv, csvFileName } from "@/lib/reports-v2/results"
import {
  EXPORT_COLUMNS,
  type Criteria,
  type ExportColumns,
  type FixedCopy,
  type FolderOption,
  type IsoDate,
  type ReportListItem,
  type Teammate,
  type Visibility,
} from "@/lib/reports-v2/types"

// Destructive confirms: the secondary button in red (there is no on-red token for a filled one).
const BTN_DANGER =
  "cursor-pointer transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none inline-flex h-11 items-center justify-center gap-2 rounded-xl border-[1.5px] border-red bg-background px-5 font-semibold text-red hover:bg-surface-2"

// ── Shared pieces ────────────────────────────────────────────────────────

/**
 * Keeps the last target while a window fades out (the parent sets it to null to close), and counts
 * each opening so a form starts fresh every time.
 */
function useHeld<T>(value: T | null): { held: T | null; epoch: number } {
  const [state, setState] = React.useState<{ held: T | null; epoch: number; open: boolean }>({
    held: value,
    epoch: 0,
    open: value !== null,
  })
  if (value !== null && (!state.open || value !== state.held)) {
    setState({ held: value, epoch: state.open ? state.epoch : state.epoch + 1, open: true })
  } else if (value === null && state.open) {
    setState({ ...state, open: false })
  }
  return { held: state.held, epoch: state.epoch }
}

/** "report" in Reports, "list" on Donors: the same windows, worded for where they open. */
export type Noun = "report" | "list"

export function Shell({
  open,
  onClose,
  title,
  description,
  testId,
  wide,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  testId: string
  wide?: boolean
  children: React.ReactNode
}) {
  const returnFocus = useReturnFocus()
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent
        {...returnFocus}
        data-testid={testId}
        className={`max-h-[85dvh] overflow-y-auto ${wide ? "sm:max-w-lg" : "sm:max-w-md"}`}
      >
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold wrap-anywhere">{title}</DialogTitle>
          <DialogDescription className={description ? "text-base text-ink-2" : "sr-only"}>
            {description ?? title}
          </DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

export function DialogForm({
  onSubmit,
  onCancel,
  busy,
  disabled,
  submitLabel,
  busyLabel,
  cancelLabel = "Cancel",
  danger,
  error,
  children,
}: {
  onSubmit: () => void
  onCancel: () => void
  busy: boolean
  disabled?: boolean
  submitLabel: string
  busyLabel: string
  cancelLabel?: string
  danger?: boolean
  error: string | null
  children?: React.ReactNode
}) {
  const errorRef = React.useRef<HTMLParagraphElement>(null)
  React.useEffect(() => {
    if (error) errorRef.current?.focus()
  }, [error])

  return (
    <form
      noValidate
      aria-busy={busy}
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy) onSubmit()
      }}
      className="flex flex-col gap-4"
    >
      {children}
      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="m-0 text-base text-red outline-none">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={onCancel} disabled={busy}>
          {cancelLabel}
        </button>
        <button type="submit" className={danger ? BTN_DANGER : BTN_PRIMARY} disabled={busy || disabled}>
          {busy ? busyLabel : submitLabel}
        </button>
      </div>
    </form>
  )
}

/** What a failed report request says, from its status. */
function failText(status: number, fallback: string, noun: Noun = "report"): string {
  if (status === 403) return `Only the person who made this ${noun} can do that.`
  if (status === 404) return `That ${noun} is no longer here.`
  return fallback
}

// ── Rename ───────────────────────────────────────────────────────────────

export function RenameReportDialog(props: {
  report: ReportListItem | null
  onClose(): void
  onDone(title: string): void
  noun?: Noun
}) {
  const { held, epoch } = useHeld(props.report)
  const noun = props.noun ?? "report"
  return (
    <Shell open={props.report !== null} onClose={props.onClose} title={`Rename this ${noun}`} testId="rename-report-dialog">
      {held && <RenameForm key={epoch} report={held} noun={noun} onClose={props.onClose} onDone={props.onDone} />}
    </Shell>
  )
}

function RenameForm({
  report,
  noun,
  onClose,
  onDone,
}: {
  report: ReportListItem
  noun: Noun
  onClose: () => void
  onDone: (title: string) => void
}) {
  const [name, setName] = React.useState(report.title)
  const [fieldError, setFieldError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)

  async function submit() {
    const title = name.trim()
    if (title.length < 1 || title.length > 120) {
      setFieldError("Enter a name of 1 to 120 characters.")
      inputRef.current?.focus()
      return
    }
    setFieldError(null)
    setError(null)
    setBusy(true)
    try {
      const res = await fetch(`/api/reports/${encodeURIComponent(report.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      })
      if (!res.ok) {
        setError(failText(res.status, "Couldn't rename that. Try again.", noun))
        return
      }
      toast.success("Renamed.")
      onDone(title)
    } catch {
      setError("Couldn't rename that. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <DialogForm onSubmit={submit} onCancel={onClose} busy={busy} submitLabel="Save" busyLabel="Saving…" error={error}>
      <Field id="rename-report-name" label="Name">
        <input
          ref={inputRef}
          id="rename-report-name"
          type="text"
          autoComplete="off"
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? "rename-report-error" : undefined}
          className={INPUT}
        />
        {fieldError && (
          <p id="rename-report-error" role="alert" className="m-0 text-base text-red">
            {fieldError}
          </p>
        )}
      </Field>
    </DialogForm>
  )
}

// ── Delete ───────────────────────────────────────────────────────────────

export function DeleteReportDialog(props: {
  report: ReportListItem | null
  onClose(): void
  onDone(): void
  noun?: Noun
}) {
  const { held, epoch } = useHeld(props.report)
  const noun = props.noun ?? "report"
  return (
    <Shell
      open={props.report !== null}
      onClose={props.onClose}
      title={`Delete “${held?.title ?? ""}”?`}
      description="This can't be undone."
      testId="delete-report-dialog"
    >
      {held && <DeleteForm key={epoch} report={held} noun={noun} onClose={props.onClose} onDone={props.onDone} />}
    </Shell>
  )
}

function DeleteForm({
  report,
  noun,
  onClose,
  onDone,
}: {
  report: ReportListItem
  noun: Noun
  onClose: () => void
  onDone: () => void
}) {
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)

  async function submit() {
    setError(null)
    setBusy(true)
    try {
      const res = await fetch(`/api/reports/${encodeURIComponent(report.id)}`, { method: "DELETE" })
      // Already gone is what the person wanted.
      if (!res.ok && res.status !== 404) {
        setError(failText(res.status, "Couldn't delete that. Try again.", noun))
        return
      }
      // A list says which one: the page it was on is back on Everyone.
      toast.success(noun === "list" ? `Deleted “${report.title}”.` : "Deleted.")
      onDone()
    } catch {
      setError("Couldn't delete that. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <DialogForm
      onSubmit={submit}
      onCancel={onClose}
      cancelLabel="Keep it"
      busy={busy}
      submitLabel="Delete"
      busyLabel="Deleting…"
      danger
      error={error}
    />
  )
}

// ── Share ────────────────────────────────────────────────────────────────

export function ShareReportDialog(props: {
  report: ReportListItem | null
  team: Teammate[]
  viewerId: string
  onClose(): void
  onDone(): void
  noun?: Noun
}) {
  const { held, epoch } = useHeld(props.report)
  const noun = props.noun ?? "report"
  return (
    <Shell
      open={props.report !== null}
      onClose={props.onClose}
      title={`Share this ${noun}`}
      description={held ? `Who can see “${held.title}”.` : undefined}
      testId="share-report-dialog"
    >
      {held && (
        <ShareForm
          key={epoch}
          report={held}
          team={props.team}
          viewerId={props.viewerId}
          noun={noun}
          onClose={props.onClose}
          onDone={props.onDone}
        />
      )}
    </Shell>
  )
}

function ShareForm({
  report,
  team,
  viewerId,
  noun,
  onClose,
  onDone,
}: {
  report: ReportListItem
  team: Teammate[]
  viewerId: string
  noun: Noun
  onClose: () => void
  onDone: () => void
}) {
  const others = React.useMemo(() => team.filter((t) => t.userId !== viewerId), [team, viewerId])
  const [mode, setMode] = React.useState<Visibility>(report.visibility)
  const [picked, setPicked] = React.useState<string[]>(() =>
    report.sharedWith.filter((id) => others.some((t) => t.userId === id))
  )
  const [pickError, setPickError] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const pickRef = React.useRef<HTMLFieldSetElement>(null)

  function toggle(id: string, on: boolean) {
    setPickError(false)
    setPicked((prev) => (on ? [...prev, id] : prev.filter((p) => p !== id)))
  }

  async function submit() {
    if (mode === "specific" && picked.length === 0) {
      setPickError(true)
      pickRef.current?.querySelector<HTMLInputElement>("input")?.focus()
      return
    }
    setError(null)
    setBusy(true)
    try {
      // One call sets the visibility and replaces the share list together.
      const res = await fetch(`/api/reports/${encodeURIComponent(report.id)}/shares`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organization_wide: mode === "shared",
          user_ids: mode === "specific" ? picked : [],
        }),
      })
      if (!res.ok) {
        setError(failText(res.status, "Couldn't update sharing. Try again.", noun))
        return
      }
      toast.success("Sharing updated.")
      onDone()
    } catch {
      setError("Couldn't update sharing. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <DialogForm onSubmit={submit} onCancel={onClose} busy={busy} submitLabel="Save" busyLabel="Saving…" error={error}>
      <RadioList
        legend={`Who can see this ${noun}`}
        name="share-report-mode"
        value={mode}
        onChange={(v) => {
          setPickError(false)
          setMode(v === "shared" ? "shared" : v === "specific" ? "specific" : "private")
        }}
        options={[
          { value: "private", label: "Only me" },
          { value: "shared", label: "Everyone on the team" },
          { value: "specific", label: "Specific people" },
        ]}
      />
      {mode === "specific" && (
        <fieldset ref={pickRef} disabled={busy} className="m-0 flex min-w-0 flex-col gap-1 border-0 border-l-2 border-border p-0 pl-4">
          <legend className="sr-only">People who can see it</legend>
          {others.length === 0 ? (
            <p className="m-0 text-base text-ink-2">No one else is on the team yet.</p>
          ) : (
            others.map((t) => (
              <CheckRow key={t.userId} label={t.name} checked={picked.includes(t.userId)} onChange={(on) => toggle(t.userId, on)} />
            ))
          )}
          {pickError && (
            <p role="alert" className="m-0 text-base text-red">
              Pick at least one person.
            </p>
          )}
        </fieldset>
      )}
    </DialogForm>
  )
}

// ── Move ─────────────────────────────────────────────────────────────────

const NO_FOLDER = "none"
const NEW_FOLDER = "new"

export function MoveReportDialog(props: {
  report: ReportListItem | null
  folders: FolderOption[]
  onClose(): void
  onDone(): void
}) {
  const { held, epoch } = useHeld(props.report)
  return (
    <Shell
      open={props.report !== null}
      onClose={props.onClose}
      title="Move to folder"
      description={held ? `Where “${held.title}” lives.` : undefined}
      testId="move-report-dialog"
    >
      {held && <MoveForm key={epoch} report={held} folders={props.folders} onClose={props.onClose} onDone={props.onDone} />}
    </Shell>
  )
}

function MoveForm({
  report,
  folders,
  onClose,
  onDone,
}: {
  report: ReportListItem
  folders: FolderOption[]
  onClose: () => void
  onDone: () => void
}) {
  const [choice, setChoice] = React.useState<string>(
    report.folderId && folders.some((f) => f.id === report.folderId) ? report.folderId : NO_FOLDER
  )
  const [name, setName] = React.useState("")
  const [nameError, setNameError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const nameRef = React.useRef<HTMLInputElement>(null)
  /** The folder made by an earlier try whose move then failed, so Try again does not make a second one. */
  const made = React.useRef<{ name: string; id: string } | null>(null)

  async function submit() {
    let folderName = ""
    if (choice === NEW_FOLDER) {
      folderName = name.trim()
      if (folderName.length < 1 || folderName.length > 60) {
        setNameError("Enter a name of 1 to 60 characters.")
        nameRef.current?.focus()
        return
      }
    }
    setNameError(null)
    setError(null)
    setBusy(true)
    try {
      let target: string | null = choice === NO_FOLDER ? null : choice
      if (choice === NEW_FOLDER) {
        if (made.current?.name !== folderName) made.current = { name: folderName, id: (await createFolder(folderName)).id }
        target = made.current.id
      }
      await moveReportToFolder(report.id, target)
      toast.success("Moved.")
      onDone()
    } catch {
      setError("Couldn't move that. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <DialogForm onSubmit={submit} onCancel={onClose} busy={busy} submitLabel="Save" busyLabel="Saving…" error={error}>
      <RadioList
        legend="Folder"
        name="move-report-folder"
        value={choice}
        onChange={(v) => {
          setChoice(v)
          setNameError(null)
          if (v === NEW_FOLDER) requestAnimationFrame(() => nameRef.current?.focus())
        }}
        options={[
          { value: NO_FOLDER, label: "No folder" },
          ...folders.map((f) => ({ value: f.id, label: f.name })),
          { value: NEW_FOLDER, label: "New folder…" },
        ]}
      />
      {choice === NEW_FOLDER && (
        <Field id="move-report-new-folder" label="Folder name">
          <input
            ref={nameRef}
            id="move-report-new-folder"
            type="text"
            autoComplete="off"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? "move-report-new-folder-error" : undefined}
            className={INPUT}
          />
          {nameError && (
            <p id="move-report-new-folder-error" role="alert" className="m-0 text-base text-red">
              {nameError}
            </p>
          )}
        </Field>
      )}
    </DialogForm>
  )
}

// ── Remove a folder ──────────────────────────────────────────────────────

export function RemoveFolderDialog(props: { folder: FolderOption | null; onClose(): void; onDone(): void }) {
  const { held, epoch } = useHeld(props.folder)
  return (
    <Shell
      open={props.folder !== null}
      onClose={props.onClose}
      title={`Remove the folder “${held?.name ?? ""}”?`}
      description="Its reports are kept, without a folder."
      testId="remove-folder-dialog"
    >
      {held && <RemoveFolderForm key={epoch} folder={held} onClose={props.onClose} onDone={props.onDone} />}
    </Shell>
  )
}

function RemoveFolderForm({
  folder,
  onClose,
  onDone,
}: {
  folder: FolderOption
  onClose: () => void
  onDone: () => void
}) {
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)

  async function submit() {
    setError(null)
    setBusy(true)
    try {
      await deleteFolder(folder.id)
      toast.success("Folder removed.")
      onDone()
    } catch {
      setError("Couldn't remove that folder. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <DialogForm
      onSubmit={submit}
      onCancel={onClose}
      cancelLabel="Keep it"
      busy={busy}
      submitLabel="Remove folder"
      busyLabel="Removing…"
      danger
      error={error}
    />
  )
}

// ── Export ───────────────────────────────────────────────────────────────

export type ExportTarget =
  | { kind: "live"; title: string; criteria: Criteria; columns: ExportColumns; today: IsoDate; reportId?: string }
  | { kind: "table"; title: string; table: FixedCopy; today: IsoDate }

const COLUMN_GROUPS: ReadonlyArray<{ name: string; ids: readonly string[] }> = [
  { name: "Name", ids: ["first_name", "last_name", "display_name"] },
  { name: "Contact", ids: ["email", "phone"] },
  {
    name: "Addresses",
    ids: ["street_address", "city", "state", "zip", "mailing_street", "mailing_city", "mailing_state", "mailing_zip"],
  },
  { name: "Giving", ids: ["lifetime_value", "donation_date", "last_gift_date", "last_gift_amount"] },
]

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function ExportDialog(props: {
  target: ExportTarget | null
  onClose(): void
  onColumnsChosen?(columns: ExportColumns): void
}) {
  const { held, epoch } = useHeld(props.target)
  return (
    <Shell
      open={props.target !== null}
      onClose={props.onClose}
      title="Export"
      description={held ? `“${held.title}”` : undefined}
      testId="export-report-dialog"
      wide
    >
      {held && <ExportForm key={epoch} target={held} onClose={props.onClose} onColumnsChosen={props.onColumnsChosen} />}
    </Shell>
  )
}

function ExportForm({
  target,
  onClose,
  onColumnsChosen,
}: {
  target: ExportTarget
  onClose: () => void
  onColumnsChosen?: (columns: ExportColumns) => void
}) {
  const [format, setFormat] = React.useState<"csv" | "pdf">("csv")
  const [columns, setColumns] = React.useState<string[]>(() =>
    target.kind === "live" ? target.columns.filter((id) => EXPORT_COLUMNS.some((c) => c.id === id)) : []
  )
  const [columnError, setColumnError] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const columnsRef = React.useRef<HTMLDivElement>(null)

  function toggle(id: string, on: boolean) {
    setColumnError(false)
    setColumns((prev) => (on ? [...prev, id] : prev.filter((c) => c !== id)))
  }

  async function submit() {
    let ordered: string[] = []
    if (target.kind === "live") {
      ordered = EXPORT_COLUMNS.map((c) => c.id).filter((id) => columns.includes(id))
      if (ordered.length === 0) {
        setColumnError(true)
        columnsRef.current?.querySelector<HTMLInputElement>("input")?.focus()
        return
      }
    }
    setError(null)
    setBusy(true)
    try {
      let headers: string[]
      let rows: string[][]
      if (target.kind === "live") {
        const res = await exportReportV2({
          criteria: target.criteria,
          columns: ordered,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          reportId: target.reportId,
        })
        if (!res.ok) {
          setError("Couldn't export just now.")
          return
        }
        headers = res.data.headers
        rows = res.data.rows
      } else {
        headers = target.table.headers
        rows = target.table.rows
      }

      if (format === "csv") {
        const blob = new Blob(["\uFEFF", buildCsv(headers, rows)], { type: "text/csv;charset=utf-8" })
        download(blob, csvFileName(target.title, target.today))
      } else {
        const { exportReportToPdf } = await import("@/lib/pdf-export")
        exportReportToPdf(target.title, headers, rows)
      }

      if (target.kind === "live") onColumnsChosen?.(ordered)
      toast.success("Exported.")
      onClose()
    } catch {
      setError("Couldn't export just now.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <DialogForm onSubmit={submit} onCancel={onClose} busy={busy} submitLabel="Export" busyLabel="Exporting…" error={error}>
      <RadioList
        legend="File type"
        name="export-report-format"
        value={format}
        onChange={(v) => setFormat(v === "pdf" ? "pdf" : "csv")}
        options={[
          { value: "csv", label: "Spreadsheet (CSV)" },
          { value: "pdf", label: "PDF" },
        ]}
      />
      {target.kind === "live" && (
        <div ref={columnsRef} className="flex flex-col gap-3">
          <p className="m-0 font-semibold text-ink">Columns</p>
          {COLUMN_GROUPS.map((group) => (
            <fieldset key={group.name} disabled={busy} className="m-0 flex min-w-0 flex-col border-0 p-0">
              <legend className="mb-1 text-sm/5 font-semibold text-ink-2">{group.name}</legend>
              <div className="grid gap-x-2 sm:grid-cols-2">
                {group.ids.map((id) => (
                  <CheckRow
                    key={id}
                    label={EXPORT_COLUMNS.find((c) => c.id === id)?.label ?? id}
                    checked={columns.includes(id)}
                    onChange={(on) => toggle(id, on)}
                  />
                ))}
              </div>
            </fieldset>
          ))}
          {columnError && (
            <p role="alert" className="m-0 text-base text-red">
              Pick at least one column.
            </p>
          )}
        </div>
      )}
    </DialogForm>
  )
}
