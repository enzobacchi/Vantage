"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { toast } from "sonner"

import { addGiftV2, addGivingOptionV2 } from "@/app/actions/giving"
import { searchDonors, type SearchDonorResult } from "@/app/actions/search"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { AddPersonDialog } from "@/components/v2/donors/add-person-dialog"
import { PanelSheet } from "@/components/v2/giving/gift-panel"
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { formatCurrency } from "@/lib/format"
import {
  addedMessage,
  checkDraft,
  emptyDraft,
  nextDraft,
  NOTE_MAX,
  type AddGiftDraft,
  type AddGiftErrors,
  type AddGiftField,
} from "@/lib/giving/add-gift"
import { SETTABLE_METHOD_OPTIONS } from "@/lib/giving/methods"
import type { GivingOption, GivingShell, SettableMethod } from "@/lib/giving/types"
import { cn } from "@/lib/utils"

const INPUT =
  "h-11 w-full rounded-xl border-[1.5px] border-border-strong bg-background px-3 text-base text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
// The select's trigger, drawn like the text boxes beside it.
const TRIGGER = `${INPUT} cursor-pointer shadow-none focus-visible:ring-0 data-[size=default]:h-11`
const LABEL = "font-semibold text-ink"
const ERROR = "m-0 text-base text-red"

const SEARCH_DELAY_MS = 200
const MAX_MATCHES = 6
const NONE = "none"
const NEW = "new"
const SAVE_FAILED = "Couldn't save the gift. Please try again."

type LabelType = "fund" | "campaign" | "category"

const LABEL_WORDS: Record<LabelType, { label: string; none: string; add: string; name: string }> = {
  fund: { label: "Fund", none: "No fund", add: "New fund…", name: "Name of the new fund" },
  campaign: { label: "Campaign", none: "No campaign", add: "New campaign…", name: "Name of the new campaign" },
  category: { label: "Category", none: "No category", add: "New category…", name: "Name of the new category" },
}

const DRAFT_KEY: Record<LabelType, "fundId" | "campaignId" | "categoryId"> = {
  fund: "fundId",
  campaign: "campaignId",
  category: "categoryId",
}

export interface AddGiftSheetProps {
  open: boolean
  shell: GivingShell
  onClose: () => void
  /** After each gift is saved: the list and Trends read their numbers again. */
  onSaved: () => void
  /** A label was added, or one turned out to be gone: reload the shell. */
  onShellStale: () => void
}

/**
 * "Add a gift by hand": a sheet from the right (440px; full width on a phone), on the same Radix
 * Dialog copy as the gift panel. It closes only by its own buttons or Escape, never by a click
 * outside, so a half-typed gift is not lost to a stray click or to a menu that opens over the page.
 */
export function AddGiftSheet({ open, shell, onClose, onSaved, onShellStale }: AddGiftSheetProps) {
  const [personOpen, setPersonOpen] = React.useState(false)
  /** True while a gift is on its way to the server: the sheet stays, so a failure can be said in it. */
  const saving = React.useRef(false)
  return (
    <PanelSheet
      open={open}
      onOpenChange={(o) => {
        if (!o && !saving.current) onClose()
      }}
      testId="add-gift-sheet"
      contentProps={{
        onInteractOutside: (e) => e.preventDefault(),
        onFocusOutside: (e) => e.preventDefault(),
        onEscapeKeyDown: (e) => {
          // Escape belongs to the window on top, or to the new label's name box (which cancels the
          // naming itself); Radix hears the key before React does, so it is held back here.
          const at = document.activeElement
          const naming = at instanceof HTMLElement && at.dataset.labelName !== undefined
          if (personOpen || naming || saving.current) e.preventDefault()
        },
      }}
    >
      <DialogPrimitive.Title className="px-6 pt-12 text-xl leading-7 font-bold text-ink">Add a gift by hand</DialogPrimitive.Title>
      <DialogPrimitive.Description className="px-6 text-ink-2">
        For a check, cash or anything that didn&apos;t arrive on its own.
      </DialogPrimitive.Description>
      {open && (
        <AddGiftForm
          shell={shell}
          personOpen={personOpen}
          setPersonOpen={setPersonOpen}
          savingRef={saving}
          onClose={onClose}
          onSaved={onSaved}
          onShellStale={onShellStale}
        />
      )}
    </PanelSheet>
  )
}

interface Person {
  id: string
  name: string
}

function AddGiftForm({
  shell,
  personOpen,
  setPersonOpen,
  onClose,
  onSaved,
  onShellStale,
  savingRef,
}: Omit<AddGiftSheetProps, "open"> & {
  personOpen: boolean
  setPersonOpen: (open: boolean) => void
  savingRef: React.RefObject<boolean>
}) {
  const formRef = React.useRef<HTMLFormElement>(null)
  const [draft, setDraft] = React.useState<AddGiftDraft>(() => emptyDraft(shell.today))
  const [person, setPerson] = React.useState<Person | null>(null)
  const [query, setQuery] = React.useState("")
  const [searched, setSearched] = React.useState<{ query: string; results: SearchDonorResult[] } | null>(null)
  const [errors, setErrors] = React.useState<AddGiftErrors & { form?: string }>({})
  const [saving, setSaving] = React.useState<"close" | "another" | null>(null)
  /** Labels added in this sheet, shown at once; the shell catches up when it reloads. */
  const [added, setAdded] = React.useState<Record<LabelType, GivingOption[]>>({ fund: [], campaign: [], category: [] })
  const [count, setCount] = React.useState(0)

  const searchRef = React.useRef<HTMLInputElement>(null)
  const changeRef = React.useRef<HTMLButtonElement>(null)
  const amountRef = React.useRef<HTMLInputElement>(null)
  const dateRef = React.useRef<HTMLInputElement>(null)
  const noteRef = React.useRef<HTMLTextAreaElement>(null)
  const searchId = React.useRef(0)

  const trimmed = query.trim()

  // Look up people 200ms after typing stops; an older answer never replaces a newer one.
  React.useEffect(() => {
    const id = ++searchId.current
    const timer = setTimeout(async () => {
      if (!trimmed) {
        setSearched(null)
        return
      }
      try {
        const results = await searchDonors(trimmed)
        if (id === searchId.current) setSearched({ query: trimmed, results })
      } catch {
        if (id === searchId.current) setSearched({ query: trimmed, results: [] })
      }
    }, SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [trimmed])

  const set = <K extends keyof AddGiftDraft>(key: K, value: AddGiftDraft[K]) => setDraft((d) => ({ ...d, [key]: value }))
  const clearError = (field: AddGiftField) => setErrors((e) => ({ ...e, [field]: undefined, form: undefined }))

  function choose(next: Person) {
    setPerson(next)
    set("donorId", next.id)
    clearError("person")
    setTimeout(() => amountRef.current?.focus(), 0)
  }

  function changePerson() {
    setPerson(null)
    set("donorId", null)
    setQuery("")
    setSearched(null)
    setTimeout(() => searchRef.current?.focus(), 0)
  }

  function focusField(field: AddGiftField) {
    if (field === "person") (searchRef.current ?? changeRef.current)?.focus()
    else if (field === "amount") amountRef.current?.focus()
    else if (field === "date") dateRef.current?.focus()
    else noteRef.current?.focus()
  }

  async function save(mode: "close" | "another") {
    if (saving !== null) return
    // A new fund, campaign or category typed but not added yet would be silently left off the gift.
    const pending = Array.from(formRef.current?.querySelectorAll<HTMLInputElement>("input[data-label-name]") ?? []).find(
      (el) => el.value.trim() !== "",
    )
    if (pending) {
      setErrors({ form: `Press Add to keep "${pending.value.trim()}", or Cancel to leave it out.` })
      pending.focus()
      return
    }
    const checked = checkDraft(draft, shell.today)
    if (!checked.ok) {
      setErrors(checked.errors)
      focusField(checked.first)
      return
    }
    setErrors({})
    setSaving(mode)
    savingRef.current = true
    try {
      const result = await addGiftV2({ ...checked.gift, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      if (!result.ok) {
        if (result.reason === "person_missing") {
          changePerson()
          setErrors({ person: "We couldn't find that person. Choose again." })
        } else if (result.reason === "option_missing") {
          setDraft((d) => ({ ...d, fundId: null, campaignId: null, categoryId: null }))
          setErrors({ form: "That fund, campaign or category no longer exists. Choose again." })
          onShellStale()
        } else {
          setErrors({ form: SAVE_FAILED })
        }
        return
      }
      toast.success(addedMessage(checked.gift.amount, person?.name ?? "them"))
      onSaved()
      if (mode === "close") {
        onClose()
        return
      }
      setCount((n) => n + 1)
      setDraft((d) => nextDraft(d))
      setPerson(null)
      setQuery("")
      setSearched(null)
      setTimeout(() => searchRef.current?.focus(), 0)
    } catch {
      setErrors({ form: SAVE_FAILED })
    } finally {
      savingRef.current = false
      setSaving(null)
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    // The old entry page's habit: Cmd or Ctrl with Enter saves and readies the next one.
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !personOpen) {
      e.preventDefault()
      void save("another")
    }
  }

  const matches = searched && searched.query === trimmed ? searched.results.slice(0, MAX_MATCHES) : null
  const options: Record<LabelType, GivingOption[]> = {
    fund: merge(shell.funds, added.fund),
    campaign: merge(shell.campaigns, added.campaign),
    category: merge(shell.categories, added.category),
  }

  return (
    <>
    <form
      ref={formRef}
      noValidate
      onKeyDown={onKeyDown}
      onSubmit={(e) => {
        e.preventDefault()
        void save("close")
      }}
      className="flex grow flex-col gap-5 px-6 pb-6"
    >
      {/* Held still while a gift is being saved, so nothing typed meanwhile is lost to the reset. */}
      <fieldset disabled={saving !== null} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
      {count > 0 && (
        <p data-testid="add-gift-count" className="m-0 text-ink-2" aria-live="polite">
          {count === 1 ? "1 gift added so far." : `${count} gifts added so far.`}
        </p>
      )}

      <div className="flex flex-col gap-2">
        {person ? (
          <>
            <span className={LABEL}>Who gave it</span>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p data-testid="add-gift-person" className="m-0 min-w-0 break-words text-ink">
                {person.name}
              </p>
              <button ref={changeRef} type="button" className={BTN_TEXT} onClick={changePerson}>
                Change
              </button>
            </div>
          </>
        ) : (
          <>
            <label htmlFor="add-gift-search" className={LABEL}>
              Who gave it
            </label>
            <input
              ref={searchRef}
              id="add-gift-search"
              data-testid="add-gift-search"
              type="text"
              autoComplete="off"
              placeholder="A name or an email"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-invalid={errors.person ? true : undefined}
              aria-describedby={errors.person ? "add-gift-person-error" : undefined}
              className={INPUT}
            />
            {matches && matches.length > 0 && (
              <ul className="m-0 flex list-none flex-col border-b border-border p-0">
                {matches.map((m) => (
                  <li key={m.id} className="border-t border-border">
                    <button
                      type="button"
                      data-testid="add-gift-match"
                      onClick={() => choose({ id: m.id, name: m.display_name ?? "Unnamed" })}
                      className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-sm px-1 py-2 text-left text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
                    >
                      <span className="min-w-0 break-words">{m.display_name ?? "Unnamed"}</span>
                      <span className="shrink-0 text-sm text-ink-2 tabular-nums">
                        {formatCurrency(m.total_lifetime_value)} lifetime
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {matches && matches.length === 0 && <p className="m-0 text-ink-2">No one by that name yet.</p>}
            {errors.person && (
              <p id="add-gift-person-error" role="alert" className={ERROR}>
                {errors.person}
              </p>
            )}
            <div>
              <button type="button" data-testid="add-gift-new-person" className={cn(BTN_TEXT, "-ml-2")} onClick={() => setPersonOpen(true)}>
                Add someone new
              </button>
            </div>
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-2">
          <label htmlFor="add-gift-amount" className={LABEL}>
            Amount
          </label>
          <div className="relative">
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-2">
              $
            </span>
            <input
              ref={amountRef}
              id="add-gift-amount"
              data-testid="add-gift-amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={draft.amount}
              onChange={(e) => {
                set("amount", e.target.value)
                clearError("amount")
              }}
              aria-invalid={errors.amount ? true : undefined}
              aria-describedby={errors.amount ? "add-gift-amount-error" : undefined}
              className={cn(INPUT, "pl-7 tabular-nums")}
            />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="add-gift-date" className={LABEL}>
            Date
          </label>
          <input
            ref={dateRef}
            id="add-gift-date"
            data-testid="add-gift-date"
            type="date"
            value={draft.date}
            onChange={(e) => {
              set("date", e.target.value)
              clearError("date")
            }}
            aria-invalid={errors.date ? true : undefined}
            aria-describedby={errors.date ? "add-gift-date-error" : undefined}
            className={cn(INPUT, "tabular-nums")}
          />
        </div>
        {errors.amount && (
          <p id="add-gift-amount-error" role="alert" className={cn(ERROR, "col-span-2 -mt-2")}>
            {errors.amount}
          </p>
        )}
        {errors.date && (
          <p id="add-gift-date-error" role="alert" className={cn(ERROR, "col-span-2 -mt-2")}>
            {errors.date}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="add-gift-method" className={LABEL}>
          How it was given
        </label>
        <Select value={draft.method} onValueChange={(v) => set("method", v as SettableMethod)}>
          <SelectTrigger id="add-gift-method" data-testid="add-gift-method" className={TRIGGER}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SETTABLE_METHOD_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value} className="min-h-11 cursor-pointer text-base text-ink">
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {(["fund", "campaign", "category"] as const).map((type) => (
        <LabelPicker
          key={type}
          type={type}
          options={options[type]}
          value={draft[DRAFT_KEY[type]]}
          onChange={(id) => {
            set(DRAFT_KEY[type], id)
            setErrors((e) => ({ ...e, form: undefined }))
          }}
          onAdded={(option) => {
            setAdded((a) => ({ ...a, [type]: [...a[type], option] }))
            set(DRAFT_KEY[type], option.id)
            onShellStale()
          }}
        />
      ))}

      <div className="flex flex-col gap-2">
        <label htmlFor="add-gift-note" className={LABEL}>
          Note <span className="font-normal text-ink-2">(optional)</span>
        </label>
        <textarea
          ref={noteRef}
          id="add-gift-note"
          data-testid="add-gift-note"
          rows={2}
          maxLength={NOTE_MAX}
          value={draft.note}
          onChange={(e) => {
            set("note", e.target.value)
            clearError("note")
          }}
          aria-invalid={errors.note ? true : undefined}
          aria-describedby={errors.note ? "add-gift-note-error" : undefined}
          className={cn(INPUT, "h-auto resize-none py-2.5")}
        />
        {errors.note && (
          <p id="add-gift-note-error" role="alert" className={ERROR}>
            {errors.note}
          </p>
        )}
      </div>

      </fieldset>

      {errors.form && (
        <p data-testid="add-gift-error" role="alert" className={ERROR}>
          {errors.form}
        </p>
      )}

      {/* Always in reach: the form is taller than a laptop window, so the buttons stay at the foot of the sheet.
          A phone has room for the two save buttons only; the X at the top closes. */}
      <div className="sticky bottom-0 -mx-6 -mb-6 mt-auto flex items-center gap-2 border-t border-border bg-background px-6 py-4">
        <button type="button" className={cn(BTN_TEXT, "mr-auto -ml-2 max-sm:hidden")} onClick={onClose} disabled={saving !== null}>
          {count > 0 ? "Done" : "Cancel"}
        </button>
        <button
          type="button"
          data-testid="add-gift-save-another"
          className={cn(BTN_SECONDARY, "px-4 whitespace-nowrap max-sm:grow")}
          onClick={() => void save("another")}
          disabled={saving !== null}
          aria-busy={saving === "another"}
        >
          {saving === "another" ? "Saving…" : "Save and add another"}
        </button>
        <button type="submit" data-testid="add-gift-save" className={cn(BTN_PRIMARY, "px-4 whitespace-nowrap")} disabled={saving !== null} aria-busy={saving === "close"}>
          {saving === "close" ? "Saving…" : "Save gift"}
        </button>
      </div>
    </form>
    {/* Outside the form: React passes a window's events up to the component that rendered it, and this one has a form of its own. */}
    <AddPersonDialog
      open={personOpen}
      onOpenChange={setPersonOpen}
      onAdded={(p) => {
        setPersonOpen(false)
        choose(p)
      }}
    />
    </>
  )
}

/** The shell's labels, then any added in this sheet that the shell does not list yet. */
function merge(known: readonly GivingOption[], added: readonly GivingOption[]): GivingOption[] {
  const ids = new Set(known.map((o) => o.id))
  return [...known, ...added.filter((o) => !ids.has(o.id))]
}

/** One optional label: none, one of the organisation's own, or a new one named in place. */
function LabelPicker({
  type,
  options,
  value,
  onChange,
  onAdded,
}: {
  type: LabelType
  options: GivingOption[]
  value: string | null
  onChange: (id: string | null) => void
  onAdded: (option: GivingOption) => void
}) {
  const words = LABEL_WORDS[type]
  const [naming, setNaming] = React.useState(false)
  const [name, setName] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const nameRef = React.useRef<HTMLInputElement>(null)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const id = `add-gift-${type}`

  function stopNaming() {
    setNaming(false)
    setName("")
    setError(null)
    setTimeout(() => triggerRef.current?.focus(), 0)
  }

  async function add() {
    const wanted = name.trim()
    if (!wanted) {
      setError("Give it a name.")
      nameRef.current?.focus()
      return
    }
    const same = options.find((o) => o.name.trim().toLowerCase() === wanted.toLowerCase())
    if (same) {
      onChange(same.id)
      stopNaming()
      return
    }
    setBusy(true)
    try {
      const result = await addGivingOptionV2({ type, name: wanted })
      if (result.ok) {
        onAdded(result.option)
        stopNaming()
      } else {
        setError(result.reason === "exists" ? "There is already one with that name." : "Couldn't add that. Try again.")
        nameRef.current?.focus()
      }
    } catch {
      setError("Couldn't add that. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={LABEL}>
        {words.label} <span className="font-normal text-ink-2">(optional)</span>
      </label>
      <Select
        value={naming ? NEW : (value ?? NONE)}
        onValueChange={(v) => {
          // Radix reports "" for one moment when the chosen label was added to the list in the same
          // step (its hidden native select has no such option yet). It is never a choice made here.
          if (v === "") return
          if (v === NEW) {
            setNaming(true)
            setTimeout(() => nameRef.current?.focus(), 0)
            return
          }
          setNaming(false)
          setError(null)
          onChange(v === NONE ? null : v)
        }}
      >
        <SelectTrigger ref={triggerRef} id={id} data-testid={id} className={TRIGGER}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE} className="min-h-11 cursor-pointer text-base text-ink-2">
            {words.none}
          </SelectItem>
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id} className="min-h-11 cursor-pointer text-base text-ink">
              {o.name}
            </SelectItem>
          ))}
          <SelectItem value={NEW} data-testid={`${id}-new`} className="min-h-11 cursor-pointer text-base font-semibold text-indigo-text">
            {words.add}
          </SelectItem>
        </SelectContent>
      </Select>
      {naming && (
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-name`} className="sr-only">
            {words.name}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={nameRef}
              id={`${id}-name`}
              data-testid={`${id}-name`}
              data-label-name=""
              type="text"
              autoComplete="off"
              maxLength={100}
              placeholder={words.name}
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setError(null)
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
                  e.preventDefault()
                  void add()
                } else if (e.key === "Escape") {
                  e.preventDefault()
                  e.stopPropagation()
                  stopNaming()
                }
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-name-error` : undefined}
              className={cn(INPUT, "min-w-0 flex-1")}
            />
            <button type="button" data-testid={`${id}-add`} className={BTN_SECONDARY} onClick={() => void add()} disabled={busy}>
              {busy ? "Adding…" : "Add"}
            </button>
            <button type="button" className={BTN_TEXT} onClick={stopNaming} disabled={busy}>
              Cancel
            </button>
          </div>
          {error && (
            <p id={`${id}-name-error`} role="alert" className={ERROR}>
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
