"use client"

import * as React from "react"
import { Download, Gauge, Mail, Merge, Tag, Tags, Trash2, UserCheck, X } from "lucide-react"
import { toast } from "sonner"

import { getDonorDetailsV2 } from "@/app/actions/donors-list"
import { bulkAssignDonors, bulkDeleteDonors, mergeDonors } from "@/app/actions/donors"
import { bulkAssignTag, bulkRemoveTag } from "@/app/actions/tags"
import { EmailComposeDialog, type EmailRecipient } from "@/components/email/email-compose-dialog"
import { BulkDialog, RadioList, people } from "@/components/v2/donors/bulk-dialogs"
import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { BulkMeterDialog } from "@/components/v2/meter-toggle/bulk-meter-dialog"
import { buildDonorCsv, csvFileName } from "@/lib/donors-list/csv"
import { lastGiftCell, townOf } from "@/lib/donors-list/format"
import type { IndexRow, OwnerOption, TagOption } from "@/lib/donors-list/types"
import { emailEnabled } from "@/lib/features"
import { TEMPLATES_HREF } from "@/lib/templates/rules"
import { cn } from "@/lib/utils"

export interface BulkBarProps {
  /** The ticked people, in list order; 1 to 50. */
  selected: IndexRow[]
  tags: TagOption[]
  owners: OwnerOption[]
  viewerId: string
  /** "YYYY-MM-DD", for the file name. */
  today: string
  onClear: () => void
  /** When the organisation chooses who has a meter: offer switching meters on or off. */
  meterSwitches?: boolean
  /** Called after any successful save: the list clears the ticks and reloads. */
  onChanged: () => void
  /** With a list chosen: makes the file for these people with the list's columns, in place of the usual one. */
  onExport?: (ids: string[]) => Promise<void>
}

type Open = "add-tag" | "remove-tag" | "assign" | "meter" | "merge" | "delete" | null

const ICON = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const

/** One person's name, or "3 people". */
function who(selected: IndexRow[]): string {
  return selected.length === 1 ? selected[0].name : people(selected.length)
}

export function BulkBar({
  selected,
  tags,
  owners,
  viewerId,
  today,
  onClear,
  meterSwitches = false,
  onChanged,
  onExport,
}: BulkBarProps) {
  const [open, setOpen] = React.useState<Open>(null)
  const [busy, setBusy] = React.useState<"export" | "email" | null>(null)
  const [recipients, setRecipients] = React.useState<EmailRecipient[] | null>(null)
  const ids = React.useMemo(() => selected.map((r) => r.id), [selected])
  const close = () => setOpen(null)

  async function exportFile() {
    setBusy("export")
    if (onExport) {
      // A list is chosen: its columns go in the file, and the screen that knows them makes it.
      try {
        await onExport(ids)
      } finally {
        setBusy(null)
      }
      return
    }
    try {
      const result = await getDonorDetailsV2({ ids })
      if (!result.ok) throw new Error(result.reason)
      const csv = buildDonorCsv(result.rows, result.customFields)
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = csvFileName(today)
      link.click()
      URL.revokeObjectURL(url)
      toast(`Exported ${people(result.rows.length)}`)
    } catch {
      toast.error("Couldn't export. Try again.")
    } finally {
      setBusy(null)
    }
  }

  async function startEmail() {
    setBusy("email")
    try {
      const result = await getDonorDetailsV2({ ids })
      if (!result.ok) throw new Error(result.reason)
      setRecipients(result.rows.map((r) => ({ donorId: r.id, donorEmail: r.email, donorName: r.name })))
    } catch {
      toast.error("Couldn't load their email addresses. Try again.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <div
      role="region"
      aria-label="Actions for the selected people"
      data-testid="bulk-bar"
      className="flex flex-wrap items-center gap-x-1 gap-y-2 rounded-2xl border border-border bg-surface px-4 py-2"
    >
      <span data-testid="bulk-count" aria-live="polite" className="mr-3 font-semibold text-ink">
        {selected.length} selected
      </span>
      {/* From 768px this wrapper is not there (`contents`). Under it the actions are one row that slides
          sideways, below the count and Clear. */}
      <div className="contents max-md:order-last max-md:-mx-4 max-md:flex max-md:basis-full max-md:gap-1 max-md:overflow-x-auto max-md:px-4 max-md:[scrollbar-width:none] max-md:[&>button]:shrink-0 max-md:[&>button]:whitespace-nowrap">
      <button type="button" data-testid="bulk-add-tag" className={BTN_TEXT} onClick={() => setOpen("add-tag")}>
        <Tag {...ICON} />
        Add tag
      </button>
      <button type="button" data-testid="bulk-remove-tag" className={BTN_TEXT} onClick={() => setOpen("remove-tag")}>
        <Tags {...ICON} />
        Remove tag
      </button>
      <button type="button" data-testid="bulk-assign" className={BTN_TEXT} onClick={() => setOpen("assign")}>
        <UserCheck {...ICON} />
        Assign
      </button>
      {meterSwitches && (
        <button type="button" data-testid="bulk-meter" className={BTN_TEXT} onClick={() => setOpen("meter")}>
          <Gauge {...ICON} />
          Meter
        </button>
      )}
      <button type="button" data-testid="bulk-export" className={BTN_TEXT} onClick={exportFile} disabled={busy !== null}>
        <Download {...ICON} />
        Export
      </button>
      {emailEnabled && (
        <button type="button" data-testid="bulk-email" className={BTN_TEXT} onClick={startEmail} disabled={busy !== null}>
          <Mail {...ICON} />
          Send email
        </button>
      )}
      {selected.length === 2 && (
        <button type="button" data-testid="bulk-merge" className={BTN_TEXT} onClick={() => setOpen("merge")}>
          <Merge {...ICON} />
          Merge
        </button>
      )}
      <button
        type="button"
        data-testid="bulk-delete"
        className={cn(BTN_TEXT, "text-red")}
        onClick={() => setOpen("delete")}
      >
        <Trash2 {...ICON} />
        Delete
      </button>
      </div>
      <button type="button" data-testid="bulk-clear" className={`${BTN_TEXT} ml-auto`} onClick={onClear}>
        <X {...ICON} />
        Clear
      </button>

      {open === "meter" && <BulkMeterDialog donorIds={ids} onClose={close} onChanged={onChanged} />}
      {(open === "add-tag" || open === "remove-tag") && (
        <TagDialog mode={open === "add-tag" ? "add" : "remove"} selected={selected} tags={tags} onClose={close} onChanged={onChanged} />
      )}
      {open === "assign" && (
        <AssignDialog selected={selected} owners={owners} viewerId={viewerId} onClose={close} onChanged={onChanged} />
      )}
      {open === "merge" && selected.length === 2 && (
        <MergeDialog selected={selected} today={today} onClose={close} onChanged={onChanged} />
      )}
      {open === "delete" && <DeleteDialog selected={selected} onClose={close} onChanged={onChanged} />}
      {recipients && (
        <EmailComposeDialog
          mode="bulk"
          open
          onOpenChange={(o) => {
            if (!o) setRecipients(null)
          }}
          recipients={recipients}
          onSent={onChanged}
          manageTemplatesHref={TEMPLATES_HREF}
        />
      )}
    </div>
  )
}

interface DialogProps {
  selected: IndexRow[]
  onClose: () => void
  onChanged: () => void
}

function TagDialog({ mode, selected, tags, onClose, onChanged }: DialogProps & { mode: "add" | "remove"; tags: TagOption[] }) {
  const [tagId, setTagId] = React.useState<string | null>(null)
  const add = mode === "add"
  const n = selected.length
  const title = add ? `Add a tag to ${people(n)}` : `Remove a tag from ${people(n)}`

  async function confirm() {
    const tag = tags.find((t) => t.id === tagId)
    if (!tag) throw new Error("No tag chosen")
    const ids = selected.map((r) => r.id)
    if (add) await bulkAssignTag(ids, tag.id)
    else await bulkRemoveTag(ids, tag.id)
    toast(add ? `Tagged ${who(selected)} as ${tag.name}` : `Removed ${tag.name} from ${who(selected)}`)
    onChanged()
  }

  const none = tags.length === 0
  return (
    <BulkDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={none ? "There are no tags to choose from." : "Choose one tag."}
      confirmLabel={none ? null : add ? "Add tag" : "Remove tag"}
      confirmDisabled={tagId === null}
      onConfirm={confirm}
    >
      {none ? (
        <p className="m-0 text-base text-ink-2">No tags yet. Add one from a person&apos;s profile, under More about.</p>
      ) : (
        <RadioList
          legend="Tag"
          name="bulk-tag"
          options={tags.map((t) => ({ value: t.id, label: t.name }))}
          value={tagId}
          onChange={setTagId}
        />
      )}
    </BulkDialog>
  )
}

const NO_ONE = "none"

function AssignDialog({ selected, owners, viewerId, onClose, onChanged }: DialogProps & { owners: OwnerOption[]; viewerId: string }) {
  const [choice, setChoice] = React.useState<string | null>(null)
  const n = selected.length

  async function confirm() {
    if (choice === null) throw new Error("No one chosen")
    const userId = choice === NO_ONE ? null : choice
    await bulkAssignDonors(
      selected.map((r) => r.id),
      userId
    )
    if (userId === null) {
      toast(n === 1 ? "No one looks after this person now" : `No one looks after these ${n} people now`)
    } else if (userId === viewerId) {
      toast(`You now look after ${people(n)}`)
    } else {
      const name = owners.find((o) => o.userId === userId)?.name ?? "They"
      toast(`${name} now looks after ${people(n)}`)
    }
    onChanged()
  }

  return (
    <BulkDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Who looks after ${n === 1 ? "this person" : `these ${n} people`}?`}
      description="Choose one team member, or no one."
      confirmLabel="Assign"
      confirmDisabled={choice === null}
      onConfirm={confirm}
    >
      <RadioList
        legend="Team member"
        name="bulk-owner"
        options={[
          ...owners.map((o) => ({ value: o.userId, label: o.userId === viewerId ? "You" : o.name })),
          { value: NO_ONE, label: "No one" },
        ]}
        value={choice}
        onChange={setChoice}
      />
    </BulkDialog>
  )
}

function MergeDialog({ selected, today, onClose, onChanged }: DialogProps & { today: string }) {
  const [keepId, setKeepId] = React.useState<string>(selected[0].id)

  async function confirm() {
    const keep = selected.find((r) => r.id === keepId)
    const other = selected.find((r) => r.id !== keepId)
    if (!keep || !other) throw new Error("Pick a record to keep")
    await mergeDonors(keep.id, other.id)
    toast(`Merged into ${keep.name}`)
    onChanged()
  }

  return (
    <BulkDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Merge these two records"
      description="Choose the record to keep."
      confirmLabel="Merge"
      savingLabel="Merging…"
      destructive
      onConfirm={confirm}
    >
      <RadioList
        legend="Record to keep"
        name="bulk-keep"
        options={selected.map((r) => ({
          value: r.id,
          label: r.name,
          detail: [townOf(r), lastGiftCell(r.lastGiftAmount, r.lastGiftDate, today)].filter(Boolean).join(" · "),
        }))}
        value={keepId}
        onChange={setKeepId}
      />
      <p className="m-0 text-base text-ink-2">
        Gifts, touchpoints, notes and tags move to the record you keep. The other record is deleted. This can&apos;t be undone.
      </p>
    </BulkDialog>
  )
}

function DeleteDialog({ selected, onClose, onChanged }: DialogProps) {
  const n = selected.length

  async function confirm() {
    const deleted = await bulkDeleteDonors(selected.map((r) => r.id))
    toast(`Deleted ${people(deleted)}`)
    onChanged()
  }

  return (
    <BulkDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={n === 1 ? `Delete ${selected[0].name}?` : `Delete ${people(n)}?`}
      description="Their gifts, touchpoints, notes and tags are deleted too. This can't be undone."
      confirmLabel={n === 1 ? "Delete" : `Delete ${people(n)}`}
      savingLabel="Deleting…"
      destructive
      onConfirm={confirm}
    />
  )
}
