"use client"

import * as React from "react"

import { Checkbox } from "@/components/ui/checkbox"
import { PopoverSheet } from "@/components/v2/donor-lists/popover-sheet"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { sameColumns, toggleColumn } from "@/lib/catalogue/columns"
import { availableColumns, DEFAULT_COLUMNS, MAX_COLUMNS, type Column, type ColumnId } from "@/lib/catalogue/parts"
import { LIST_WORDS } from "@/lib/donor-lists/words"
import { SETUP_WORDS } from "@/lib/donor-setup/rules"
import { FIELD_WORDS, type FieldDef } from "@/lib/reports-v2/fields"

const GROUPS: ReadonlyArray<Column["group"]> = ["giving", "relationship", "contact", "fields"]
const GROUP_NAME: Record<Column["group"], string> = { ...LIST_WORDS.groups, fields: FIELD_WORDS.group }
const ROW =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-ink hover:bg-surface-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:text-ink-3 has-[:disabled]:hover:bg-transparent"
const HEADING = "m-0 px-3 pt-3 pb-1 text-sm/5 font-semibold text-ink-2"
const BOX = "size-5"

/** The Columns button on the list bar and the window it opens: which columns the table shows. */
export function ColumnsPopover(props: {
  columns: readonly ColumnId[]
  meter: boolean
  /** The organisation's own fields: a fourth group, after Contact. */
  fields: readonly FieldDef[]
  /** Owners and admins: with no fields, a line pointing to Fields and tags takes the group's place. */
  canManageFields: boolean
  /** Opens the Fields and tags sheet (this window is closed first). */
  onOpenFieldsTags: () => void
  onChange: (columns: ColumnId[]) => void
}) {
  const { columns, meter, fields, canManageFields, onOpenFieldsTags, onChange } = props
  const [open, setOpen] = React.useState(false)
  const limitId = React.useId()
  const parts = availableColumns({ meter }, fields)
  const full = columns.length >= MAX_COLUMNS
  const usual = DEFAULT_COLUMNS.filter((id) => id !== "meter" || meter)

  const trigger = (
    <button type="button" data-testid="list-columns" aria-haspopup="dialog" aria-expanded={open} className={BTN_SECONDARY}>
      {LIST_WORDS.columns}
    </button>
  )

  return (
    <PopoverSheet
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      title={LIST_WORDS.columns}
      description={LIST_WORDS.columnsHint}
      showTitle
      align="end"
    >
      <div data-testid="columns-popover" className="flex flex-col p-2">
        <p className="m-0 px-3 pb-1 text-sm/5 text-ink-2">{LIST_WORDS.columnsHint}</p>
        <label className={ROW}>
          <Checkbox data-testid="column-person" checked disabled className={BOX} />
          <span className="min-w-0 flex-1 truncate">Person</span>
        </label>
        {GROUPS.map((group) => {
          const inGroup = parts.filter((p) => p.group === group)
          if (inGroup.length === 0) return null
          return (
            <div key={group} role="group" aria-label={GROUP_NAME[group]}>
              <p aria-hidden="true" className={HEADING}>
                {GROUP_NAME[group]}
              </p>
              {inGroup.map((part) => {
                const on = columns.includes(part.id)
                const blocked = !on && full
                return (
                  <label key={part.id} className={ROW}>
                    <Checkbox
                      data-testid={`column-${part.id}`}
                      checked={on}
                      disabled={blocked}
                      aria-describedby={blocked ? limitId : undefined}
                      onCheckedChange={(v) => onChange(toggleColumn(columns, part.id, v === true, fields))}
                      className={BOX}
                    />
                    <span className="min-w-0 flex-1 truncate">{part.label}</span>
                  </label>
                )
              })}
            </div>
          )
        })}
        {fields.length === 0 && canManageFields && (
          <p data-testid="columns-no-fields" className="m-0 px-3 pt-3 text-sm/5 text-ink-2">
            {LIST_WORDS.noFields.before}
            <button
              type="button"
              data-testid="columns-open-fields-tags"
              onClick={() => {
                setOpen(false)
                onOpenFieldsTags()
              }}
              className={`${BTN_TEXT} -mx-2 align-baseline`}
            >
              {SETUP_WORDS.open}
            </button>
            {LIST_WORDS.noFields.after}
          </p>
        )}
        {full && (
          <p id={limitId} role="status" data-testid="columns-limit" className="m-0 px-3 pt-2 text-sm/5 text-ink-2">
            {LIST_WORDS.columnsLimit}
          </p>
        )}
        <div className="mt-2 border-t border-border px-1 pt-2">
          <button
            type="button"
            data-testid="columns-usual"
            disabled={sameColumns(columns, usual)}
            onClick={() => onChange([...usual])}
            className={`${BTN_TEXT} disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {LIST_WORDS.usualColumns}
          </button>
        </div>
      </div>
    </PopoverSheet>
  )
}
