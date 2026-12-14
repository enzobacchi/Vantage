"use client"

import * as React from "react"
import { toast } from "sonner"

import { saveReportV2, updateReportCriteriaV2 } from "@/app/actions/reports-v2"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { ListsData } from "@/components/v2/donor-lists/lists-picker"
import { NameListDialog } from "@/components/v2/donor-lists/name-list-dialog"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { ConditionsDialog } from "@/components/v2/reports-v2/conditions-dialog"
import { DeleteReportDialog, RenameReportDialog, ShareReportDialog } from "@/components/v2/reports-v2/report-dialogs"
import type { ColumnId } from "@/lib/catalogue/parts"
import { barState, currentCriteria, type ListMeta } from "@/lib/donor-lists/view"
import { copyName, LIST_WORDS, savedToast } from "@/lib/donor-lists/words"
import type { ListChoice } from "@/lib/donors-list/types"
import { resolvePeriod, sameCriteria } from "@/lib/reports-v2/criteria"
import { proposedName } from "@/lib/reports-v2/results"
import type { Clock, Criteria, Period, ReportListItem } from "@/lib/reports-v2/types"

const timeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone
const EVERYONE: Criteria = { conditions: [] }

/** A window that needs the organisation's tags and team, which are read with the lists. */
type Pending =
  | { kind: "conditions"; initial: Criteria; fresh: boolean }
  | { kind: "name"; mode: "save_as" | "save_copy" }
  | { kind: "share"; item: ReportListItem }

/**
 * Everything that makes or changes a list on Donors: the save button, Undo changes and More on
 * the list bar, and the windows they open (who is on it, its name, rename, share, delete). It
 * holds no list itself: the Donors screen owns the choice and is told what to show next.
 *
 * Saving goes through Reports' two writes, always with the columns, so what is saved is a list.
 * Nothing here writes donor or gift data.
 */
export function useListManager(args: {
  choice: ListChoice | null
  meta: ListMeta | null
  /** The list's people are on screen (not loading, not needing attention). */
  ready: boolean
  /** The columns now showing: only ones that exist (a gone field column is never saved). */
  columns: readonly ColumnId[]
  lists: { data: ListsData; refresh: () => void }
  /** A tag or owner switched on when New list is pressed: its first conditions. */
  seed: { tagId: string | null; owner: string | null }
  /** A new unsaved list with these people. */
  onStart(criteria: Criteria): void
  /** The same list with another people rule (or back to the stored one): the page starts over. */
  onPeople(next: ListChoice): void
  /** The list on screen is now this saved one; the people and the page stay. */
  onSaved(next: ListChoice, meta: ListMeta): void
  /** The saved list's name or sharing changed: read it again in place. */
  onRenamed(meta: ListMeta): void
  onShared(): void
  /** The list was deleted: back to Everyone, with nothing said about leaving. */
  onDeleted(): void
  /** A save found the list deleted meanwhile: as when opening a list that is gone. */
  onGone(): void
  /** Downloads the list's file; null while it has no one to write (or a file is being made). */
  onExport: (() => void) | null
}): {
  /** Opens "Who is on this list" for a new list. */
  newList: () => void
  /** Opens it for the chosen list; null when this viewer may not (a teammate's list needing attention). */
  changeWho: (() => void) | null
  /** The save button, Undo changes and More, for the list bar. */
  controls: React.ReactNode
  dialogs: React.ReactNode
} {
  const { choice, meta, ready, columns, lists } = args
  const [pending, setPending] = React.useState<Pending | null>(null)
  const [conditionsKey, setConditionsKey] = React.useState(0)
  const [renaming, setRenaming] = React.useState<ReportListItem | null>(null)
  const [deleting, setDeleting] = React.useState<ReportListItem | null>(null)
  const [saving, setSaving] = React.useState(false)
  /** The guard itself: two presses in one tick both see the state as it was. */
  const savingNow = React.useRef(false)

  const status = lists.data.status
  const home = lists.data.status === "ready" ? lists.data.home : null
  const refreshLists = lists.refresh

  /** Opens a window once the tags and the team are known, reading them if nothing has yet. */
  function ask(next: Pending) {
    if (status === "idle" || status === "error") refreshLists()
    if (next.kind === "conditions") setConditionsKey((k) => k + 1)
    setPending(next)
  }

  // The tags and the team could not be read: say so instead of waiting for ever.
  const stuck = pending !== null && status === "error"
  React.useEffect(() => {
    if (!stuck) return
    void Promise.resolve().then(() => {
      setPending(null)
      toast.error(LIST_WORDS.pickerError)
    })
  }, [stuck])

  const state = choice === null ? null : barState(choice, meta)
  const people = choice === null ? null : currentCriteria(choice, meta)
  const saved = choice !== null && choice.id !== null ? meta : null
  const mine = saved?.item.canManage ?? false

  function newList() {
    const conditions: Criteria["conditions"] = []
    if (args.seed.tagId !== null) conditions.push({ kind: "tagged", tagIds: [args.seed.tagId] })
    if (args.seed.owner !== null) conditions.push({ kind: "owner", who: args.seed.owner })
    ask({ kind: "conditions", initial: { conditions }, fresh: true })
  }

  // A teammate's list that needs attention is theirs to fix; anything else can be changed (and
  // then saved as a copy when it is not yours).
  const mayChangeWho = choice !== null && (ready || choice.id === null || mine)
  const changeWho = mayChangeWho ? () => ask({ kind: "conditions", initial: people ?? EVERYONE, fresh: false }) : null

  function submitConditions(criteria: Criteria) {
    const asked = pending
    setPending(null)
    if (asked?.kind !== "conditions") return
    if (asked.fresh || choice === null) {
      args.onStart(criteria)
      return
    }
    const stored = choice.id !== null && meta !== null && sameCriteria(criteria, meta.criteria)
    args.onPeople({ ...choice, criteria: stored ? null : criteria })
  }

  async function saveNew(title: string): Promise<boolean> {
    if (choice === null || people === null) return false
    const res = await saveReportV2({ criteria: people, title, timeZone: timeZone(), listColumns: [...columns] })
    if (!res.ok) return false
    setPending(null)
    args.onSaved(
      { id: res.data.id, criteria: null, columns: null },
      { item: res.data, criteria: people, columns: [...columns], droppedColumns: 0 }
    )
    toast.success(savedToast(title))
    refreshLists()
    return true
  }

  async function saveChanges() {
    if (choice === null || choice.id === null || people === null || savingNow.current) return
    savingNow.current = true
    setSaving(true)
    let res: Awaited<ReturnType<typeof updateReportCriteriaV2>> | null = null
    try {
      res = await updateReportCriteriaV2({
        reportId: choice.id,
        criteria: people,
        timeZone: timeZone(),
        listColumns: [...columns],
      })
    } catch {
      res = null
    }
    savingNow.current = false
    setSaving(false)
    if (res !== null && !res.ok && res.reason === "not_found") {
      args.onGone()
      refreshLists()
      return
    }
    if (res === null || !res.ok) {
      toast.error(LIST_WORDS.saveError)
      return
    }
    args.onSaved(
      { id: choice.id, criteria: null, columns: null },
      { item: res.data, criteria: people, columns: [...columns], droppedColumns: 0 }
    )
    toast.success(res.data.visibility === "private" ? LIST_WORDS.saved : LIST_WORDS.savedShared)
    refreshLists()
  }

  function undo() {
    if (choice === null || choice.id === null) return
    args.onPeople({ id: choice.id, criteria: null, columns: null })
  }

  // ── The bar ──────────────────────────────────────────────────────────────

  const saveLabel =
    state?.save === "save_as"
      ? LIST_WORDS.saveAs
      : state?.save === "save_changes"
        ? LIST_WORDS.saveChanges
        : state?.save === "save_copy"
          ? LIST_WORDS.saveCopy
          : null

  function pressSave() {
    if (state?.save === "save_changes") void saveChanges()
    else if (state?.save === "save_as") ask({ kind: "name", mode: "save_as" })
    else if (state?.save === "save_copy") ask({ kind: "name", mode: "save_copy" })
  }

  const controls =
    choice === null ? null : (
      <>
        {ready && saveLabel !== null && (
          <button type="button" data-testid="list-save" disabled={saving} onClick={pressSave} className={`${BTN_SECONDARY} disabled:opacity-50`}>
            {saveLabel}
          </button>
        )}
        {state?.canUndo && (
          <button type="button" data-testid="list-undo" onClick={undo} className={BTN_TEXT}>
            {LIST_WORDS.undo}
          </button>
        )}
        {changeWho !== null && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" data-testid="list-more" aria-label={LIST_WORDS.moreLabel} className={BTN_SECONDARY}>
                {LIST_WORDS.more}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" data-testid="list-more-menu">
              <DropdownMenuItem className="min-h-11 text-base" onSelect={changeWho}>
                {LIST_WORDS.changeWho}
              </DropdownMenuItem>
              {saved !== null && mine && (
                <DropdownMenuItem className="min-h-11 text-base" onSelect={() => setRenaming(saved.item)}>
                  {LIST_WORDS.rename}
                </DropdownMenuItem>
              )}
              {saved !== null && mine && (
                <DropdownMenuItem className="min-h-11 text-base" onSelect={() => ask({ kind: "share", item: saved.item })}>
                  {LIST_WORDS.share}
                </DropdownMenuItem>
              )}
              {saved !== null && ready && (
                <DropdownMenuItem className="min-h-11 text-base" onSelect={() => ask({ kind: "name", mode: "save_copy" })}>
                  {LIST_WORDS.saveCopy}
                </DropdownMenuItem>
              )}
              {saved !== null && ready && (
                <DropdownMenuItem
                  className="min-h-11 text-base"
                  disabled={args.onExport === null}
                  onSelect={() => args.onExport?.()}
                >
                  {LIST_WORDS.exportList}
                </DropdownMenuItem>
              )}
              {saved !== null && mine && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="min-h-11 text-base text-red focus:text-red" onSelect={() => setDeleting(saved.item)}>
                    {LIST_WORDS.delete}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </>
    )

  // ── The windows ──────────────────────────────────────────────────────────

  let proposed: string | null = null
  if (pending?.kind === "name" && home !== null && people !== null) {
    if (pending.mode === "save_copy" && saved !== null) {
      proposed = copyName(saved.item.title)
    } else {
      const clock: Clock = { today: home.today, fiscalYearStartMonth: home.fiscalYearStartMonth }
      proposed = proposedName(
        people,
        { viewerId: home.viewerId, team: home.team, tags: home.tags, clock, fields: home.fields },
        (p: Period) => resolvePeriod(p, clock)
      )
    }
  }

  const dialogs = (
    <>
      {pending?.kind === "conditions" && home !== null && (
        <ConditionsDialog
          key={conditionsKey}
          open
          onOpenChange={(open) => {
            if (!open) setPending(null)
          }}
          initial={pending.initial}
          home={home}
          onSubmit={submitConditions}
          words={{
            title: LIST_WORDS.whoTitle,
            description: LIST_WORDS.whoDescription,
            submit: LIST_WORDS.whoSubmit,
            atMost: LIST_WORDS.whoAtMost,
          }}
          allowEmpty
        />
      )}
      <NameListDialog proposed={proposed} onClose={() => setPending(null)} onSave={saveNew} />
      <RenameReportDialog
        noun="list"
        report={renaming}
        onClose={() => setRenaming(null)}
        onDone={(title) => {
          const was = renaming
          setRenaming(null)
          if (was !== null && meta !== null && meta.item.id === was.id) args.onRenamed({ ...meta, item: { ...meta.item, title } })
          refreshLists()
        }}
      />
      <ShareReportDialog
        noun="list"
        report={pending?.kind === "share" && home !== null ? pending.item : null}
        team={home?.team ?? []}
        viewerId={home?.viewerId ?? ""}
        onClose={() => setPending(null)}
        onDone={() => {
          setPending(null)
          args.onShared()
          refreshLists()
        }}
      />
      <DeleteReportDialog
        noun="list"
        report={deleting}
        onClose={() => setDeleting(null)}
        onDone={() => {
          setDeleting(null)
          args.onDeleted()
          refreshLists()
        }}
      />
    </>
  )

  return { newList, changeWho, controls, dialogs }
}
