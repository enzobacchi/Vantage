"use client"

import * as React from "react"

import {
  addFieldV2,
  addTagV2,
  deleteFieldV2,
  deleteTagV2,
  getDonorSetupV2,
  mergeTagsV2,
  renameTagV2,
  updateFieldV2,
  type SetupChangeV2Result,
} from "@/app/actions/donor-setup"
import { Chip } from "@/components/v2/chip"
import {
  BTN_DANGER,
  BTN_SECONDARY,
  BTN_TEXT,
  ErrorLine,
  HELP,
  INPUT,
  LABEL,
  ListSkeleton,
  PANEL,
  TEXTAREA,
  WhoCanLine,
} from "@/components/v2/settings/shared"
import { LabelList, type LabelAction } from "@/components/v2/setup/label-list"
import { IN_PLACE, SetupSheet } from "@/components/v2/setup/setup-sheet"
import {
  choicesProblem,
  cleanFieldLabel,
  deleteFieldButton,
  deleteTagButton,
  FIELD_LABEL_MAX,
  FIELD_TYPE_LABEL,
  FIELD_TYPES,
  fieldExistsLine,
  fieldTypeLine,
  MAX_FIELDS,
  mergeButton,
  mergeLines,
  parseChoices,
  peopleLine,
  SETUP_WORDS as W,
  TAG_NAME_MAX,
  tagDeleteLines,
  tagExistsLine,
  tagNameTaken,
  type DonorSetup,
  type FieldType,
  type ManagedField,
  type ManagedTag,
} from "@/lib/donor-setup/rules"
import { cn } from "@/lib/utils"

/**
 * "Fields and tags" (`design-system/vantage/pages/settings.md` → Release 3b): the organisation's
 * tags and the extra fields on a person. Anyone can add a tag; owners and admins rename, merge and
 * delete tags and change fields (the server checks; a member gets the lists as text).
 */
export function FieldsTagsSheet({
  open,
  onClose,
  onChanged,
  onShowTag,
}: {
  open: boolean
  onClose: () => void
  /** A tag or field was added, changed or removed: the list reads itself again. */
  onChanged: () => void
  /** "18 people" was pressed: the page closes the sheet and lists them. */
  onShowTag: (tagId: string) => void
}) {
  return (
    <SetupSheet open={open} onClose={onClose} testId="fields-tags-sheet" title={W.title} description={W.about}>
      <Body onChanged={onChanged} onShowTag={onShowTag} />
    </SetupSheet>
  )
}

type FieldRow = ManagedField & { name: string }

function Body({ onChanged, onShowTag }: { onChanged: () => void; onShowTag: (tagId: string) => void }) {
  const [data, setData] = React.useState<DonorSetup | null>(null)
  const [failed, setFailed] = React.useState(false)
  const request = React.useRef(0)

  const load = React.useCallback(async (): Promise<void> => {
    const id = ++request.current
    const result = await getDonorSetupV2().catch(() => null)
    if (id !== request.current) return
    if (result?.ok) {
      setData(result.data)
      setFailed(false)
    } else setFailed(true)
  }, [])

  React.useEffect(() => {
    void Promise.resolve().then(load)
  }, [load])

  const refresh = React.useCallback(async () => {
    await load()
    onChanged()
  }, [load, onChanged])

  /** The sentence for a refusal; a list that is out of date is read again first. */
  const explain = React.useCallback(
    async (result: SetupChangeV2Result, exists: string): Promise<string | null> => {
      if (result.ok) return null
      switch (result.reason) {
        case "exists":
          return exists
        case "forbidden":
          return W.forbidden
        case "full":
          return W.fieldsFull
        case "not_set_up":
          return W.notSetUp
        case "not_found":
          await refresh()
          return W.gone
        default:
          return W.failed
      }
    },
    [refresh]
  )

  if (failed && !data) {
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorLine>{W.loadFailed}</ErrorLine>
        <button
          type="button"
          className={BTN_SECONDARY}
          onClick={() => {
            setFailed(false)
            void load()
          }}
        >
          {W.tryAgain}
        </button>
      </div>
    )
  }
  if (!data) return <ListSkeleton rows={5} label="Loading your fields and tags" />

  const { tags, canManage } = data
  const fields: FieldRow[] = data.fields.map((f) => ({ ...f, name: f.label }))
  const labelTaken = (label: string, exceptId?: string) =>
    fields.some((f) => f.id !== exceptId && f.label.trim().toLowerCase() === label.toLowerCase())

  const merge: LabelAction<ManagedTag> = {
    key: "merge",
    label: W.merge,
    hidden: () => tags.length < 2,
    panel: (tag, done, cancel) => (
      <MergePanel
        tag={tag}
        others={tags.filter((t) => t.id !== tag.id)}
        onCancel={cancel}
        onMerge={async (into) => {
          const result = await mergeTagsV2({ fromId: tag.id, intoId: into.id })
          const failure = await explain(result, W.failed)
          if (failure) return failure
          await refresh()
          done(`Merged ${tag.name} into ${into.name}.`)
          return null
        }}
      />
    ),
  }

  return (
    <>
      {!canManage && <WhoCanLine>{W.membersLine}</WhoCanLine>}
      <LabelList<ManagedTag>
        kind="tag"
        title={W.tags}
        items={tags}
        canManage={canManage}
        emptyLine={W.noTags}
        nameMax={TAG_NAME_MAX}
        words={W}
        renderName={(tag) => <Chip variant="neutral">{tag.name}</Chip>}
        renderCount={(tag) =>
          tag.people !== null && tag.people > 0 ? (
            <button
              type="button"
              data-testid="tag-people"
              aria-label={`${peopleLine(tag.people)} tagged ${tag.name}: show them`}
              onClick={() => onShowTag(tag.id)}
              className={cn(BTN_TEXT, "min-h-11 px-0 text-sm")}
            >
              {peopleLine(tag.people)}
            </button>
          ) : (
            peopleLine(tag.people)
          )
        }
        extraActions={[merge]}
        onRename={async (tag, name) => {
          if (tagNameTaken(tags, name, tag.id)) return tagExistsLine(name)
          const result = await renameTagV2({ id: tag.id, name })
          const failure = await explain(result, tagExistsLine(name))
          if (!failure) await refresh()
          return failure
        }}
        deleteLines={tagDeleteLines}
        deleteLabel={(tag) => deleteTagButton(tag.name)}
        onDelete={async (tag) => {
          const result = await deleteTagV2({ id: tag.id })
          if (!result.ok && result.reason !== "not_found") return explain(result, W.failed)
          await refresh()
          return null
        }}
        add={{
          label: W.addTag,
          onAdd: async (name) => {
            if (tagNameTaken(tags, name)) return tagExistsLine(name)
            const result = await addTagV2({ name })
            if (!result.ok) {
              if (result.reason === "exists") return tagExistsLine(name)
              return result.reason === "invalid" ? W.tagTooLong : W.failed
            }
            await refresh()
            return null
          },
        }}
      />
      <div className="flex flex-col gap-3">
        <LabelList<FieldRow>
          kind="field"
          title={W.fields}
          items={fields}
          canManage={canManage}
          emptyLine={W.noFields}
          nameMax={FIELD_LABEL_MAX}
          words={{ ...W, rename: W.edit }}
          renderCount={(field) => fieldTypeLine(field)}
          onRename={async () => null}
          editPanel={(field, done, cancel) => (
            <FieldForm
              field={field}
              taken={(label) => labelTaken(label, field.id)}
              onCancel={cancel}
              onSave={async ({ label, choices }) => {
                const result = await updateFieldV2({ id: field.id, label, choices })
                const failure = await explain(result, fieldExistsLine(label))
                if (failure) return failure
                await refresh()
                done(`Saved ${label}.`)
                return null
              }}
            />
          )}
          deleteLines={() => [W.fieldDelete]}
          deleteLabel={(field) => deleteFieldButton(field.label)}
          onDelete={async (field) => {
            const result = await deleteFieldV2({ id: field.id })
            if (!result.ok && result.reason !== "not_found") return explain(result, W.failed)
            await refresh()
            return null
          }}
        />
        {canManage && (
          <AddField
            full={fields.length >= MAX_FIELDS}
            taken={(label) => labelTaken(label)}
            onAdd={async ({ label, type, choices }) => {
              const result = await addFieldV2({ label, type, choices })
              const failure = await explain(result, fieldExistsLine(label))
              if (!failure) await refresh()
              return failure
            }}
          />
        )}
      </div>
    </>
  )
}

function MergePanel({
  tag,
  others,
  onMerge,
  onCancel,
}: {
  tag: ManagedTag
  others: ManagedTag[]
  onMerge: (into: ManagedTag) => Promise<string | null>
  onCancel: () => void
}) {
  const [intoId, setIntoId] = React.useState("")
  const [working, setWorking] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const into = others.find((t) => t.id === intoId) ?? null
  const selectId = `tag-merge-${tag.id}`
  return (
    <>
      <div className="flex flex-col gap-2">
        <label htmlFor={selectId} className={LABEL}>
          {W.mergeLabel}
        </label>
        <select
          id={selectId}
          data-testid="tag-merge-select"
          value={intoId}
          disabled={working}
          onChange={(e) => {
            setIntoId(e.target.value)
            setError(null)
          }}
          className={cn(INPUT, "text-base")}
        >
          <option value="">{W.mergePick}</option>
          {others.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      {into && (
        <div data-testid="tag-merge-lines" aria-live="polite" className="flex flex-col gap-2">
          {mergeLines(tag, into.name).map((line) => (
            <p key={line} className="m-0">
              {line}
            </p>
          ))}
        </div>
      )}
      {error && <ErrorLine>{error}</ErrorLine>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={working} onClick={onCancel} className={BTN_SECONDARY}>
          {W.cancel}
        </button>
        {into && (
          <button
            type="button"
            data-testid="tag-merge-confirm"
            disabled={working}
            className={BTN_DANGER}
            onClick={async () => {
              setWorking(true)
              setError(null)
              const failure = await onMerge(into)
              if (failure) {
                setWorking(false)
                setError(failure)
              }
            }}
          >
            {mergeButton(into.name)}
          </button>
        )}
      </div>
    </>
  )
}

type FieldInput = { label: string; type: FieldType; choices: string }

/** The label, the type (only while adding) and, for a choice, the choices. */
function FieldForm({
  field,
  taken,
  onSave,
  onCancel,
}: {
  /** The field being edited; none while adding. */
  field?: ManagedField
  taken: (label: string) => boolean
  onSave: (input: FieldInput) => Promise<string | null>
  onCancel: () => void
}) {
  const [label, setLabel] = React.useState(field?.label ?? "")
  const [type, setType] = React.useState<FieldType>(field?.type ?? "text")
  const [choices, setChoices] = React.useState(field ? field.options.join("\n") : "")
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<{ at: "label" | "choices" | "form"; text: string } | null>(null)
  const id = `field-${field?.id ?? "new"}`

  const save = async () => {
    if (saving) return
    const clean = cleanFieldLabel(label)
    if (clean === null) {
      return setError({ at: "label", text: label.trim() ? W.labelTooLong : W.needLabel })
    }
    if (taken(clean)) return setError({ at: "label", text: fieldExistsLine(clean) })
    if (type === "select") {
      const problem = choicesProblem(parseChoices(choices))
      if (problem) return setError({ at: "choices", text: problem })
    }
    setSaving(true)
    setError(null)
    const failure = await onSave({ label: clean, type, choices })
    setSaving(false)
    if (failure) setError({ at: "form", text: failure })
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-label`} className={LABEL}>
          {W.fieldLabel}
        </label>
        <input
          id={`${id}-label`}
          data-testid="field-label-input"
          value={label}
          maxLength={FIELD_LABEL_MAX}
          autoComplete="off"
          aria-invalid={error?.at === "label" ? true : undefined}
          aria-describedby={error?.at === "label" ? `${id}-label-error` : undefined}
          onChange={(e) => {
            setLabel(e.target.value)
            if (error?.at === "label") setError(null)
          }}
          className={cn(INPUT, "text-base")}
        />
        {error?.at === "label" && <ErrorLine id={`${id}-label-error`}>{error.text}</ErrorLine>}
      </div>
      {field ? (
        <p className={HELP}>
          {FIELD_TYPE_LABEL[field.type].replace("…", "")}. {W.typeFixedNow}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-type`} className={LABEL}>
            {W.fieldType}
          </label>
          <select
            id={`${id}-type`}
            data-testid="field-type-select"
            value={type}
            aria-describedby={`${id}-type-help`}
            onChange={(e) => {
              setType(FIELD_TYPES.find((t) => t === e.target.value) ?? "text")
              if (error?.at === "choices") setError(null)
            }}
            className={cn(INPUT, "text-base")}
          >
            {FIELD_TYPES.map((t) => (
              <option key={t} value={t}>
                {FIELD_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
          <p id={`${id}-type-help`} className={HELP}>
            {W.typeFixed}
          </p>
        </div>
      )}
      {type === "select" && (
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-choices`} className={LABEL}>
            {W.fieldChoices}
          </label>
          <textarea
            id={`${id}-choices`}
            data-testid="field-choices-input"
            value={choices}
            rows={4}
            aria-invalid={error?.at === "choices" ? true : undefined}
            aria-describedby={error?.at === "choices" ? `${id}-choices-help ${id}-choices-error` : `${id}-choices-help`}
            onChange={(e) => {
              setChoices(e.target.value)
              if (error?.at === "choices") setError(null)
            }}
            className={cn(TEXTAREA, "text-base")}
          />
          <p id={`${id}-choices-help`} className={HELP}>
            {W.fieldChoicesHelp}
          </p>
          {error?.at === "choices" && <ErrorLine id={`${id}-choices-error`}>{error.text}</ErrorLine>}
        </div>
      )}
      {error?.at === "form" && <ErrorLine>{error.text}</ErrorLine>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" data-testid="field-save" disabled={saving} className={BTN_SECONDARY}>
          {W.save}
        </button>
        <button type="button" disabled={saving} onClick={onCancel} className={BTN_TEXT}>
          {W.cancel}
        </button>
      </div>
    </form>
  )
}

/** "Add a field": a text button that opens the form in place, or the line that says the list is full. */
function AddField({
  full,
  taken,
  onAdd,
}: {
  full: boolean
  taken: (label: string) => boolean
  onAdd: (input: FieldInput) => Promise<string | null>
}) {
  const [open, setOpen] = React.useState(false)
  const [said, setSaid] = React.useState("")
  const opener = React.useRef<HTMLButtonElement>(null)
  const panel = React.useRef<HTMLDivElement>(null)

  const close = () => {
    setOpen(false)
    requestAnimationFrame(() => opener.current?.focus())
  }

  if (full) return <p className="m-0 text-ink-2">{W.fieldsFull}</p>
  return (
    <>
      {open ? (
        <div
          ref={panel}
          {...IN_PLACE}
          data-testid="field-add-panel"
          className={PANEL}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation()
              close()
            }
          }}
        >
          <FieldForm
            taken={taken}
            onCancel={close}
            onSave={async (input) => {
              const failure = await onAdd(input)
              if (failure) return failure
              setSaid(`Added ${input.label}.`)
              close()
              return null
            }}
          />
        </div>
      ) : (
        <button
          ref={opener}
          type="button"
          data-testid="field-add-open"
          onClick={() => {
            setOpen(true)
            requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>("input")?.focus())
          }}
          className={cn(BTN_TEXT, "-ml-2 self-start")}
        >
          {W.addField}
        </button>
      )}
      <p role="status" aria-live="polite" className="sr-only">
        {said}
      </p>
    </>
  )
}
