"use client"

import * as React from "react"
import { Loader2, MoreHorizontal } from "lucide-react"

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { IN_PLACE } from "@/components/v2/setup/setup-sheet"
import { BTN_DANGER, BTN_SECONDARY, BTN_TEXT, ErrorLine, INPUT, PANEL } from "@/components/v2/settings/shared"
import { cn } from "@/lib/utils"

/**
 * A ruled list of labels (funds, categories, tags) with everything done in place: rename turns the
 * row into a field, delete and any other step open a panel under the row, and adding is a field at
 * the foot. One row is being worked on at a time. Someone who may not change the list gets the
 * rows as text and, when adding is open to them, the add field: never a control that would fail.
 *
 * Every handler answers with null on success or the sentence to show.
 */

export interface LabelItem {
  id: string
  name: string
}

export interface LabelAction<T extends LabelItem> {
  /** Unique in the menu; also the mode a `panel` opens. */
  key: string
  label: string
  hidden?: (item: T, index: number) => boolean
  /** Runs at once (Move up). Answers with what to announce, or an error. */
  run?: (item: T) => Promise<{ said?: string; error?: string }>
  /** Opens a panel under the row instead (Merge into…). */
  panel?: (item: T, done: (said?: string) => void, cancel: () => void) => React.ReactNode
}

export interface LabelListProps<T extends LabelItem> {
  /** For test ids and element ids: "fund", "category", "tag". */
  kind: string
  title: string
  items: T[]
  canManage: boolean
  emptyLine: string
  nameMax: number
  renderName?: (item: T) => React.ReactNode
  /** The quiet line beside the name ("41 gifts"). */
  renderCount?: (item: T) => React.ReactNode
  onRename: (item: T, name: string) => Promise<string | null>
  /** In place of the one-field rename: a panel under the row (a field's label and choices). */
  editPanel?: (item: T, done: (said?: string) => void, cancel: () => void) => React.ReactNode
  /** The sentences above the red button, most important first. */
  deleteLines: (item: T) => string[]
  deleteLabel: (item: T) => string
  onDelete: (item: T) => Promise<string | null>
  extraActions?: LabelAction<T>[]
  add?: { label: string; onAdd: (name: string) => Promise<string | null> }
  words: { rename: string; delete: string; save: string; cancel: string; add: string; empty: string }
}

type Mode = { id: string; key: string } | null

function focusSoon(find: () => HTMLElement | null | undefined): void {
  // After the menu has put its own focus back and the row has redrawn.
  requestAnimationFrame(() => requestAnimationFrame(() => find()?.focus()))
}

export function LabelList<T extends LabelItem>(props: LabelListProps<T>) {
  const { kind, title, items, canManage, words } = props
  const [openMode, setMode] = React.useState<Mode>(null)
  // A row that someone else removed while it was open here takes its field or panel with it;
  // without this the other rows' menus would stay off.
  const mode = openMode && items.some((item) => item.id === openMode.id) ? openMode : null
  const [busy, setBusy] = React.useState<string | null>(null)
  const [rowError, setRowError] = React.useState<{ id: string; text: string } | null>(null)
  const [said, setSaid] = React.useState("")
  const headingId = `${kind}-list-title`

  // Looked up in the page when a handler runs (never during render): `kind` is unique on a sheet.
  const within = (selector: string) =>
    document.querySelector<HTMLElement>(`[data-label-list="${kind}"] ${selector}`)
  const trigger = (id: string) => within(`[data-row-menu="${id}"]`)
  const heading = () => document.getElementById(headingId)

  const open = (item: T, key: string) => {
    setRowError(null)
    setMode({ id: item.id, key })
    focusSoon(
      () =>
        within(`[data-row="${item.id}"] input, [data-row="${item.id}"] select`) ??
        within(`[data-row="${item.id}"] [data-autofocus]`)
    )
  }
  const close = (id: string, gone = false) => {
    setMode(null)
    focusSoon(() => (gone ? heading() : (trigger(id) ?? heading())))
  }

  const runNow = async (item: T, action: LabelAction<T>) => {
    if (!action.run || busy) return
    setBusy(item.id)
    setRowError(null)
    const result = await action.run(item)
    setBusy(null)
    if (result.error) setRowError({ id: item.id, text: result.error })
    else if (result.said) setSaid(result.said)
    focusSoon(() => trigger(item.id))
  }

  return (
    <section aria-labelledby={headingId} data-label-list={kind} data-testid={`${kind}-list`} className="flex flex-col gap-3">
      <h2 id={headingId} tabIndex={-1} className="m-0 text-lg leading-7 font-bold outline-none">
        {title}
      </h2>
      {items.length === 0 ? (
        <p className="m-0 text-ink-2">{props.emptyLine}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {items.map((item, index) => {
            const mine = mode?.id === item.id ? mode.key : null
            const extra = (props.extraActions ?? []).filter((a) => !a.hidden?.(item, index))
            const panelAction = extra.find((a) => a.key === mine && a.panel)
            return (
              <li
                key={item.id}
                data-row={item.id}
                data-testid={`${kind}-row`}
                className="flex flex-col gap-3 border-t border-border py-2 first:border-t-0"
              >
                {mine === "rename" && !props.editPanel ? (
                  <RenameField
                    kind={kind}
                    item={item}
                    max={props.nameMax}
                    words={words}
                    onSave={(name) => props.onRename(item, name)}
                    onDone={(text) => {
                      if (text) setSaid(text)
                      close(item.id)
                    }}
                  />
                ) : (
                  <div className="flex min-h-11 items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                      <span data-testid={`${kind}-name`} className="min-w-0 font-semibold break-words">
                        {props.renderName ? props.renderName(item) : item.name}
                      </span>
                      {props.renderCount && <span className="text-sm text-ink-2">{props.renderCount(item)}</span>}
                    </div>
                    {canManage && (
                      <RowMenu
                        id={item.id}
                        name={item.name}
                        busy={busy === item.id}
                        disabled={busy !== null || mode !== null}
                        actions={[
                          { key: "rename", label: words.rename, onSelect: () => open(item, "rename"), opens: true },
                          ...extra.map((a) => ({
                            key: a.key,
                            label: a.label,
                            onSelect: () => (a.panel ? open(item, a.key) : void runNow(item, a)),
                            opens: Boolean(a.panel),
                          })),
                          { key: "delete", label: words.delete, onSelect: () => open(item, "delete"), opens: true, danger: true },
                        ]}
                      />
                    )}
                  </div>
                )}
                {rowError?.id === item.id && <ErrorLine>{rowError.text}</ErrorLine>}
                {mine === "delete" && (
                  <DeletePanel
                    kind={kind}
                    lines={props.deleteLines(item)}
                    label={props.deleteLabel(item)}
                    cancel={words.cancel}
                    onDelete={() => props.onDelete(item)}
                    onCancel={() => close(item.id)}
                    onDeleted={() => close(item.id, true)}
                  />
                )}
                {mine === "rename" && props.editPanel && (
                  <div
                    {...IN_PLACE}
                    data-testid={`${kind}-edit-panel`}
                    className={PANEL}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.stopPropagation()
                        close(item.id)
                      }
                    }}
                  >
                    {props.editPanel(
                      item,
                      (text) => {
                        if (text) setSaid(text)
                        close(item.id)
                      },
                      () => close(item.id)
                    )}
                  </div>
                )}
                {panelAction?.panel && (
                  <div
                    {...IN_PLACE}
                    data-testid={`${kind}-${panelAction.key}-panel`}
                    className={PANEL}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.stopPropagation()
                        close(item.id)
                      }
                    }}
                  >
                    {panelAction.panel(
                      item,
                      (text) => {
                        if (text) setSaid(text)
                        close(item.id, true)
                      },
                      () => close(item.id)
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {props.add && <AddField kind={kind} max={props.nameMax} add={props.add} words={words} onAdded={setSaid} />}
      <p role="status" aria-live="polite" className="sr-only">
        {said}
      </p>
    </section>
  )
}

/** The "⋯" button of a ruled row and its menu. Also used by lists outside a set-up sheet (Templates on Mailings). */
export function RowMenu({
  id,
  name,
  busy,
  disabled,
  actions,
}: {
  id: string
  name: string
  busy: boolean
  disabled: boolean
  actions: { key: string; label: string; onSelect: () => void; opens: boolean; danger?: boolean }[]
}) {
  /** True when the item chosen opens a panel: focus then goes to the panel, not back to this button. */
  const opening = React.useRef(false)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-row-menu={id}
          data-testid="row-menu"
          aria-label={`More for ${name}`}
          disabled={disabled}
          className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
        >
          {busy ? (
            <Loader2 aria-hidden="true" className="size-[18px] animate-spin motion-reduce:animate-none" strokeWidth={1.75} />
          ) : (
            <MoreHorizontal aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(e) => {
          if (opening.current) e.preventDefault()
          opening.current = false
        }}
      >
        {actions.map((a) => (
          <DropdownMenuItem
            key={a.key}
            data-testid={`row-action-${a.key}`}
            className={cn("min-h-11 cursor-pointer", a.danger && "text-red focus:text-red")}
            onSelect={() => {
              opening.current = a.opens
              a.onSelect()
            }}
          >
            {a.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function RenameField<T extends LabelItem>({
  kind,
  item,
  max,
  words,
  onSave,
  onDone,
}: {
  kind: string
  item: T
  max: number
  words: LabelListProps<T>["words"]
  onSave: (name: string) => Promise<string | null>
  onDone: (said?: string) => void
}) {
  const [name, setName] = React.useState(item.name)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const errorId = `${kind}-rename-error-${item.id}`

  const save = async () => {
    if (saving) return
    const next = name.replace(/\s+/g, " ").trim()
    if (!next) return setError(words.empty)
    if (next === item.name) return onDone()
    setSaving(true)
    setError(null)
    const failure = await onSave(next)
    setSaving(false)
    if (failure) setError(failure)
    else onDone(`Renamed to ${next}.`)
  }

  return (
    <form
      {...IN_PLACE}
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation()
          onDone()
        }
      }}
    >
      <label htmlFor={`${kind}-rename-${item.id}`} className="sr-only">
        New name for {item.name}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={`${kind}-rename-${item.id}`}
          data-testid={`${kind}-rename-input`}
          value={name}
          maxLength={max}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => e.target.select()}
          className={cn(INPUT, "min-w-0 flex-1 text-base")}
        />
        <button type="submit" data-testid={`${kind}-rename-save`} disabled={saving} className={BTN_SECONDARY}>
          {words.save}
        </button>
        <button type="button" disabled={saving} onClick={() => onDone()} className={BTN_TEXT}>
          {words.cancel}
        </button>
      </div>
      {error && <ErrorLine id={errorId}>{error}</ErrorLine>}
    </form>
  )
}

/** The confirm that opens under a row: what will happen in words, Cancel first, then the red button. */
export function DeletePanel({
  kind,
  lines,
  label,
  cancel,
  onDelete,
  onCancel,
  onDeleted,
}: {
  kind: string
  lines: string[]
  label: string
  cancel: string
  onDelete: () => Promise<string | null>
  onCancel: () => void
  onDeleted: () => void
}) {
  const [working, setWorking] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  return (
    <div
      {...IN_PLACE}
      role="group"
      aria-label={label}
      data-testid={`${kind}-delete-panel`}
      className={PANEL}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation()
          onCancel()
        }
      }}
    >
      <div className="flex flex-col gap-2">
        {lines.map((line) => (
          <p key={line} className="m-0">
            {line}
          </p>
        ))}
      </div>
      {error && <ErrorLine>{error}</ErrorLine>}
      {/* Cancel comes first and takes focus: the red button is never the first focus. */}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" data-autofocus disabled={working} onClick={onCancel} className={BTN_SECONDARY}>
          {cancel}
        </button>
        <button
          type="button"
          data-testid={`${kind}-delete-confirm`}
          disabled={working}
          className={BTN_DANGER}
          onClick={async () => {
            setWorking(true)
            setError(null)
            const failure = await onDelete()
            if (failure) {
              setWorking(false)
              setError(failure)
            } else onDeleted()
          }}
        >
          {label}
        </button>
      </div>
    </div>
  )
}

function AddField<T extends LabelItem>({
  kind,
  max,
  add,
  words,
  onAdded,
}: {
  kind: string
  max: number
  add: NonNullable<LabelListProps<T>["add"]>
  words: LabelListProps<T>["words"]
  onAdded: (said: string) => void
}) {
  const [name, setName] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const id = `${kind}-add`
  const errorId = `${id}-error`
  return (
    <form
      className="flex flex-col gap-2 pt-1"
      onSubmit={async (e) => {
        e.preventDefault()
        if (saving) return
        const next = name.replace(/\s+/g, " ").trim()
        if (!next) return setError(words.empty)
        setSaving(true)
        setError(null)
        const failure = await add.onAdd(next)
        setSaving(false)
        if (failure) setError(failure)
        else {
          setName("")
          onAdded(`Added ${next}.`)
        }
      }}
    >
      <label htmlFor={id} className="text-sm leading-5 font-semibold">
        {add.label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          data-testid={`${kind}-add-input`}
          value={name}
          maxLength={max}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => {
            setName(e.target.value)
            if (error) setError(null)
          }}
          className={cn(INPUT, "min-w-0 flex-1 text-base")}
        />
        <button type="submit" data-testid={`${kind}-add-button`} disabled={saving} className={BTN_SECONDARY}>
          {words.add}
        </button>
      </div>
      {error && <ErrorLine id={errorId}>{error}</ErrorLine>}
    </form>
  )
}
