"use client"

import * as React from "react"
import { Plus, X } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { useReturnFocus } from "@/components/v2/return-focus"
import { FieldControls } from "@/components/v2/reports-v2/field-controls"
import {
  addableFields,
  addableKinds,
  defaultCondition,
  defaultFieldCondition,
  parseCriteria,
  periodChoices,
  resolvePeriod,
} from "@/lib/reports-v2/criteria"
import { FIELD_WORDS, fieldProblem, type FieldDef } from "@/lib/reports-v2/fields"
import { conditionLabel, payWords } from "@/lib/reports-v2/results"
import {
  LIFECYCLES,
  MAX_CONDITIONS,
  NO_OWNER,
  PAY_METHODS,
  type AmountOp,
  type AmountTest,
  type Clock,
  type Condition,
  type ConditionKind,
  type Criteria,
  type DateTest,
  type Lifecycle,
  type Period,
  type PeriodPreset,
  type ReportsHome,
} from "@/lib/reports-v2/types"

export type ConditionsDialogProps = {
  open: boolean
  onOpenChange(open: boolean): void
  /** What to start from; `{conditions: []}` for "Build one by hand". */
  initial: Criteria
  home: ConditionsHome
  /** Called with valid criteria (at least one condition, unless `allowEmpty`). The parent runs them and closes the window. */
  onSubmit(criteria: Criteria): void
  /** The window's own words where it is not Reports' (a list on Donors). */
  words?: { title: string; description: string; submit: string; atMost?: (max: number) => string }
  /** A list may hold no condition at all: everyone. Reports asks for at least one. */
  allowEmpty?: boolean
}

/** What the window needs to know about the organisation: Reports' page data, or the lists' part of it. */
export type ConditionsHome = Pick<
  ReportsHome,
  "viewerId" | "today" | "team" | "teamSize" | "tags" | "fiscalYearStartMonth" | "fields"
>

// ── Shared look ──────────────────────────────────────────────────────────

export const FIELD =
  "h-11 min-w-0 rounded-xl border border-border-strong bg-background px-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"

const ICON_BUTTON =
  "inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border-0 bg-transparent text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"

/** A 44px tick box with its label. Also used by the report windows. */
export function CheckRow({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 py-1 text-ink hover:bg-surface-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="size-5 shrink-0 accent-indigo"
      />
      <span>{label}</span>
    </label>
  )
}

// ── Words ────────────────────────────────────────────────────────────────

const KIND_NAMES: Record<ConditionKind, string> = {
  gave: "Gave",
  no_gift: "Did not give",
  lifetime: "Lifetime giving",
  last_gift_amount: "Last gift amount",
  last_gift_date: "Last gift date",
  first_gift: "First gift",
  gift_count: "Number of gifts",
  city: "City",
  state: "State",
  zip: "Zip code",
  paid_by: "Paid by",
  tagged: "Tagged",
  lifecycle: "Lapsed, Lost, New or Active",
  owner: "Looked after by",
  monthly_missed: "Monthly givers who missed a gift",
  field: "Your fields",
}

const PRESET_WORDS: Record<PeriodPreset, string> = {
  this_year: "this year so far",
  last_year: "last year",
  this_month: "this month so far",
  last_month: "last month",
  last_12_months: "the last 12 months",
  last_year_end: "last year-end (October to December)",
  this_fiscal_year: "this fiscal year so far",
  last_fiscal_year: "last fiscal year",
}

const OP_WORDS: Record<AmountOp, string> = {
  gte: "at least",
  gt: "more than",
  lte: "at most",
  lt: "less than",
  eq: "exactly",
  between: "between",
}

const US_STATES: ReadonlyArray<readonly [string, string]> = [
  ["AL", "Alabama"],
  ["AK", "Alaska"],
  ["AZ", "Arizona"],
  ["AR", "Arkansas"],
  ["CA", "California"],
  ["CO", "Colorado"],
  ["CT", "Connecticut"],
  ["DE", "Delaware"],
  ["DC", "District of Columbia"],
  ["FL", "Florida"],
  ["GA", "Georgia"],
  ["HI", "Hawaii"],
  ["ID", "Idaho"],
  ["IL", "Illinois"],
  ["IN", "Indiana"],
  ["IA", "Iowa"],
  ["KS", "Kansas"],
  ["KY", "Kentucky"],
  ["LA", "Louisiana"],
  ["ME", "Maine"],
  ["MD", "Maryland"],
  ["MA", "Massachusetts"],
  ["MI", "Michigan"],
  ["MN", "Minnesota"],
  ["MS", "Mississippi"],
  ["MO", "Missouri"],
  ["MT", "Montana"],
  ["NE", "Nebraska"],
  ["NV", "Nevada"],
  ["NH", "New Hampshire"],
  ["NJ", "New Jersey"],
  ["NM", "New Mexico"],
  ["NY", "New York"],
  ["NC", "North Carolina"],
  ["ND", "North Dakota"],
  ["OH", "Ohio"],
  ["OK", "Oklahoma"],
  ["OR", "Oregon"],
  ["PA", "Pennsylvania"],
  ["RI", "Rhode Island"],
  ["SC", "South Carolina"],
  ["SD", "South Dakota"],
  ["TN", "Tennessee"],
  ["TX", "Texas"],
  ["UT", "Utah"],
  ["VT", "Vermont"],
  ["VA", "Virginia"],
  ["WA", "Washington"],
  ["WV", "West Virginia"],
  ["WI", "Wisconsin"],
  ["WY", "Wyoming"],
]

const capitalise = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

// ── Small controls ───────────────────────────────────────────────────────

/** What ties an input to its row's error line; `data-wrong` is where the window puts focus. */
export type InputMarks = { "aria-invalid"?: true; "aria-describedby"?: string; "data-wrong"?: "" }

/** A number the person is typing. Holds its own text; reports NaN (which does not validate) while it is empty or not a number. */
export function NumberField({
  value,
  onChange,
  label,
  whole,
  money,
  describe,
}: {
  value: number
  onChange: (n: number) => void
  label: string
  /** Counts are whole numbers. */
  whole?: boolean
  money?: boolean
  describe?: InputMarks
}) {
  const [text, setText] = React.useState(Number.isFinite(value) ? String(value) : "")
  const pattern = whole ? /^\d+$/ : /^(\d+\.?\d*|\.\d+)$/

  function change(raw: string) {
    setText(raw)
    const clean = raw.replace(/[,\s]/g, "")
    onChange(pattern.test(clean) ? Number(clean) : Number.NaN)
  }

  return (
    <span className="inline-flex items-center gap-1">
      {money && (
        <span aria-hidden="true" className="text-ink-2">
          $
        </span>
      )}
      <input
        type="text"
        inputMode={whole ? "numeric" : "decimal"}
        autoComplete="off"
        aria-label={label}
        value={text}
        onChange={(e) => change(e.target.value)}
        className={`${FIELD} w-28 tabular-nums`}
        {...describe}
      />
    </span>
  )
}

export function DateField({
  value,
  onChange,
  label,
  describe,
}: {
  value: string
  onChange: (v: string) => void
  label: string
  describe?: InputMarks
}) {
  return (
    <input
      type="date"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`${FIELD} w-44 tabular-nums`}
      {...describe}
    />
  )
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="inline-flex items-center gap-2 text-ink-2">
      {label}
      {children}
    </label>
  )
}

function PeriodField({
  value,
  onChange,
  fiscalYearStartMonth,
  today,
}: {
  value: Period
  onChange: (p: Period) => void
  fiscalYearStartMonth: number
  today: string
}) {
  const range = "from" in value
  return (
    <>
      <select
        aria-label="Period"
        value={"preset" in value ? value.preset : "range"}
        onChange={(e) => {
          const v = e.target.value
          if (v === "range") onChange({ from: today, to: today })
          else onChange({ preset: v as PeriodPreset })
        }}
        className={FIELD}
      >
        {periodChoices(fiscalYearStartMonth).map((p) => (
          <option key={p} value={p}>
            {capitalise(PRESET_WORDS[p])}
          </option>
        ))}
        <option value="range">Between two dates</option>
      </select>
      {range && (
        <>
          <Labelled label="From">
            <DateField label="From" value={value.from} onChange={(from) => onChange({ from, to: value.to })} />
          </Labelled>
          <Labelled label="To">
            <DateField label="To" value={value.to} onChange={(to) => onChange({ from: value.from, to })} />
          </Labelled>
        </>
      )}
    </>
  )
}

type AmountKind = "lifetime" | "last_gift_amount" | "gift_count"
type AmountCondition = Extract<Condition, { kind: AmountKind }>
type DateKind = "last_gift_date" | "first_gift"
type DateCondition = Extract<Condition, { kind: DateKind }>

function withAmount(c: AmountCondition, t: AmountTest): Condition {
  switch (c.kind) {
    case "lifetime":
      return { kind: "lifetime", ...t }
    case "last_gift_amount":
      return { kind: "last_gift_amount", ...t }
    case "gift_count":
      return { kind: "gift_count", ...t }
  }
}

function withDate(c: DateCondition, t: DateTest): Condition {
  return c.kind === "last_gift_date" ? { kind: "last_gift_date", ...t } : { kind: "first_gift", ...t }
}

function AmountControls({ c, onChange }: { c: AmountCondition; onChange: (c: Condition) => void }) {
  const whole = c.kind === "gift_count"
  const money = !whole
  function setOp(op: AmountOp) {
    if (op === "between") onChange(withAmount(c, { op, amount: c.amount, amount2: c.amount }))
    else onChange(withAmount(c, { op, amount: c.amount }))
  }
  return (
    <>
      <select aria-label="Comparison" value={c.op} onChange={(e) => setOp(e.target.value as AmountOp)} className={FIELD}>
        {(Object.keys(OP_WORDS) as AmountOp[]).map((op) => (
          <option key={op} value={op}>
            {capitalise(OP_WORDS[op])}
          </option>
        ))}
      </select>
      <NumberField
        label={c.op === "between" ? "Smallest" : whole ? "Number of gifts" : "Amount"}
        value={c.amount}
        whole={whole}
        money={money}
        onChange={(amount) => onChange(withAmount(c, { op: c.op, amount, ...(c.op === "between" ? { amount2: c.amount2 ?? Number.NaN } : {}) }))}
      />
      {c.op === "between" && (
        <>
          <span className="text-ink-2">and</span>
          <NumberField
            label="Largest"
            value={c.amount2 ?? Number.NaN}
            whole={whole}
            money={money}
            onChange={(amount2) => onChange(withAmount(c, { op: "between", amount: c.amount, amount2 }))}
          />
        </>
      )}
    </>
  )
}

function DateControls({
  c,
  onChange,
  fiscalYearStartMonth,
  today,
}: {
  c: DateCondition
  onChange: (c: Condition) => void
  fiscalYearStartMonth: number
  today: string
}) {
  return (
    <>
      <select
        aria-label="When"
        value={c.when}
        onChange={(e) => {
          const when = e.target.value
          if (when === c.when) return
          if (when === "in") onChange(withDate(c, { when: "in", period: { preset: "this_year" } }))
          else onChange(withDate(c, { when: when === "before" ? "before" : "after", date: c.when === "in" ? today : c.date }))
        }}
        className={FIELD}
      >
        <option value="in">In</option>
        <option value="before">Before</option>
        <option value="after">After</option>
      </select>
      {c.when === "in" ? (
        <PeriodField
          value={c.period}
          fiscalYearStartMonth={fiscalYearStartMonth}
          today={today}
          onChange={(period) => onChange(withDate(c, { when: "in", period }))}
        />
      ) : (
        <DateField label="Date" value={c.date} onChange={(date) => onChange(withDate(c, { when: c.when, date }))} />
      )}
    </>
  )
}

function ConditionControls({
  c,
  onChange,
  home,
  errorId,
}: {
  c: Condition
  onChange: (c: Condition) => void
  home: ConditionsHome
  /** The row's error line while it is shown (field rows tie it to the wrong input). */
  errorId?: string
}) {
  const fy = home.fiscalYearStartMonth
  const today = home.today
  switch (c.kind) {
    case "gave":
      return (
        <>
          <PeriodField value={c.period} fiscalYearStartMonth={fy} today={today} onChange={(period) => onChange({ ...c, period })} />
          <select
            aria-label="Amount in that time"
            value={c.total ? c.total.op : "any"}
            onChange={(e) => {
              const v = e.target.value
              if (v === "any") onChange({ kind: "gave", period: c.period })
              else onChange({ ...c, total: { op: v === "gt" ? "gt" : "gte", amount: c.total ? c.total.amount : Number.NaN } })
            }}
            className={FIELD}
          >
            <option value="any">Any amount</option>
            <option value="gte">At least</option>
            <option value="gt">More than</option>
          </select>
          {c.total && (
            <>
              <NumberField
                label="Amount"
                money
                value={c.total.amount}
                onChange={(amount) => c.total && onChange({ ...c, total: { op: c.total.op, amount } })}
              />
              <span className="text-ink-2">in that time</span>
            </>
          )}
        </>
      )
    case "no_gift":
      return <PeriodField value={c.period} fiscalYearStartMonth={fy} today={today} onChange={(period) => onChange({ ...c, period })} />
    case "lifetime":
    case "last_gift_amount":
    case "gift_count":
      return <AmountControls c={c} onChange={onChange} />
    case "last_gift_date":
    case "first_gift":
      return <DateControls c={c} onChange={onChange} fiscalYearStartMonth={fy} today={today} />
    case "city":
      return (
        <>
          <select
            aria-label="Match"
            value={c.match}
            onChange={(e) => onChange({ ...c, match: e.target.value === "is" ? "is" : "contains" })}
            className={FIELD}
          >
            <option value="contains">Contains</option>
            <option value="is">Is</option>
          </select>
          <input
            type="text"
            aria-label="City"
            autoComplete="off"
            maxLength={100}
            value={c.text}
            onChange={(e) => onChange({ ...c, text: e.target.value })}
            className={`${FIELD} w-48`}
          />
        </>
      )
    case "state":
      return (
        <select aria-label="State" value={c.code} onChange={(e) => onChange({ ...c, code: e.target.value })} className={FIELD}>
          <option value="">Choose a state</option>
          {US_STATES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      )
    case "zip":
      return (
        <input
          type="text"
          aria-label="Zip code contains"
          autoComplete="off"
          maxLength={100}
          value={c.text}
          onChange={(e) => onChange({ ...c, text: e.target.value })}
          className={`${FIELD} w-40 tabular-nums`}
        />
      )
    case "paid_by":
      return (
        <select aria-label="Payment method" value={c.method} onChange={(e) => onChange({ ...c, method: e.target.value })} className={FIELD}>
          {PAY_METHODS.map((m) => (
            <option key={m} value={m}>
              {capitalise(payWords(m))}
            </option>
          ))}
        </select>
      )
    case "tagged":
      return (
        <fieldset className="m-0 flex min-w-0 flex-wrap gap-x-2 border-0 p-0">
          <legend className="sr-only">Any of these tags</legend>
          {home.tags.map((tag) => (
            <CheckRow
              key={tag.id}
              label={tag.name}
              checked={c.tagIds.includes(tag.id)}
              onChange={(on) =>
                onChange({ ...c, tagIds: on ? [...c.tagIds, tag.id] : c.tagIds.filter((id) => id !== tag.id) })
              }
            />
          ))}
        </fieldset>
      )
    case "lifecycle":
      return (
        <select
          aria-label="Lapsed, Lost, New or Active"
          value={c.status}
          onChange={(e) => onChange({ ...c, status: e.target.value as Lifecycle })}
          className={FIELD}
        >
          {LIFECYCLES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      )
    case "owner":
      return (
        <select aria-label="Looked after by" value={c.who} onChange={(e) => onChange({ ...c, who: e.target.value })} className={FIELD}>
          <option value={home.viewerId}>You</option>
          {home.team
            .filter((t) => t.userId !== home.viewerId)
            .map((t) => (
              <option key={t.userId} value={t.userId}>
                {t.name}
              </option>
            ))}
          <option value={NO_OWNER}>No one</option>
        </select>
      )
    case "monthly_missed":
      return null
    case "field":
      return <FieldControls c={c} def={fieldDef(c.fieldId, home.fields)} onChange={onChange} errorId={errorId} />
  }
}

// ── The window ───────────────────────────────────────────────────────────

type Row = { id: number; condition: Condition }

function isFinished(c: Condition): boolean {
  return parseCriteria({ conditions: [c] }) !== null
}

/** A field row's field, or undefined once the field has been removed. */
function fieldDef(fieldId: string, fields: readonly FieldDef[]): FieldDef | undefined {
  return fields.find((f) => f.id === fieldId)
}

/** A row's name: the kind, or for a field row the field's label. */
function rowName(c: Condition, fields: readonly FieldDef[]): string {
  if (c.kind !== "field") return KIND_NAMES[c.kind]
  return fieldDef(c.fieldId, fields)?.label ?? capitalise(FIELD_WORDS.gone)
}

/** The line under an unfinished row: what a field row is missing, else the general one. */
function rowError(c: Condition): string {
  const problem = c.kind === "field" ? fieldProblem(c.test) : null
  return problem ? FIELD_WORDS.problems[problem] : "Finish this one, or remove it."
}

export function ConditionsDialog(props: ConditionsDialogProps) {
  const returnFocus = useReturnFocus()
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        {...returnFocus}
        data-testid="conditions-dialog"
        className="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">{props.words?.title ?? "Who is in this report"}</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            {props.words?.description ?? "Everyone who matches all of these."}
          </DialogDescription>
        </DialogHeader>
        {props.open && <ConditionsForm {...props} />}
      </DialogContent>
    </Dialog>
  )
}

function ConditionsForm({ onOpenChange, initial, home, onSubmit, words, allowEmpty = false }: ConditionsDialogProps) {
  const nextId = React.useRef(initial.conditions.length)
  const [rows, setRows] = React.useState<Row[]>(() => initial.conditions.map((condition, id) => ({ id, condition })))
  const [showErrors, setShowErrors] = React.useState(false)
  // Where focus goes after the next render: a row's first control, or the Add button.
  const [, rerender] = React.useReducer((n: number) => n + 1, 0)
  const focusNext = React.useRef<{ row: number } | "add" | null>(null)
  const rowEls = React.useRef(new Map<number, HTMLLIElement>())
  const addRef = React.useRef<HTMLButtonElement>(null)
  const pendingFocus = React.useRef(false)

  const clock: Clock = React.useMemo(
    () => ({ today: home.today, fiscalYearStartMonth: home.fiscalYearStartMonth }),
    [home.today, home.fiscalYearStartMonth]
  )
  const lookups = React.useMemo(
    () => ({ viewerId: home.viewerId, team: home.team, tags: home.tags, clock, fields: home.fields }),
    [home.viewerId, home.team, home.tags, clock, home.fields]
  )

  const criteria: Criteria = { conditions: rows.map((r) => r.condition) }
  const kinds = addableKinds(criteria, { teamSize: home.teamSize }).filter((k) => k !== "tagged" || home.tags.length > 0)
  const fieldsToAdd = addableFields(criteria, home.fields)
  const atMax = rows.length >= MAX_CONDITIONS

  React.useEffect(() => {
    const want = focusNext.current
    if (want === null) return
    focusNext.current = null
    requestAnimationFrame(() => {
      if (want === "add") addRef.current?.focus()
      else {
        // The first wrong input if the row marks one (a field row's), else its first control.
        const row = rowEls.current.get(want.row)
        const wrong = row?.querySelector<HTMLElement>("[data-wrong]")
        const target = wrong && !wrong.matches("input, select") ? wrong.querySelector<HTMLElement>("input") : wrong
        ;(target ?? row?.querySelector<HTMLElement>("select, input, button"))?.focus()
      }
      pendingFocus.current = false
    })
  })

  function add(kind: Exclude<ConditionKind, "field">) {
    const id = nextId.current++
    pendingFocus.current = true
    setRows((prev) => [...prev, { id, condition: defaultCondition(kind, { viewerId: home.viewerId }) }])
    focusNext.current = { row: id }
  }

  function addField(def: FieldDef) {
    const id = nextId.current++
    pendingFocus.current = true
    setRows((prev) => [...prev, { id, condition: defaultFieldCondition(def) }])
    focusNext.current = { row: id }
  }

  function update(id: number, condition: Condition) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, condition } : r)))
  }

  function remove(id: number) {
    setRows((prev) => prev.filter((r) => r.id !== id))
    focusNext.current = "add"
  }

  function submit() {
    if (rows.length === 0 && allowEmpty) {
      onSubmit({ conditions: [] })
      return
    }
    if (rows.length === 0) {
      setShowErrors(true)
      focusNext.current = "add"
      rerender()
      return
    }
    const unfinished = rows.find((r) => !isFinished(r.condition))
    const parsed = unfinished ? null : parseCriteria(criteria)
    if (!parsed) {
      setShowErrors(true)
      if (unfinished) focusNext.current = { row: unfinished.id }
      rerender()
      return
    }
    onSubmit(parsed)
  }

  const resolve = (p: Period) => resolvePeriod(p, clock)
  const emptyError = showErrors && rows.length === 0
  const generalError = showErrors && rows.length > 0 && rows.every((r) => isFinished(r.condition))

  return (
    <>
      <div className="min-h-0 overflow-y-auto pr-1">
        {rows.length > 0 && (
          <ul className="m-0 flex list-none flex-col p-0">
            {rows.map((row) => {
              const finished = isFinished(row.condition)
              const name = rowName(row.condition, home.fields)
              const removeName = finished ? conditionLabel(row.condition, lookups, resolve) : name
              const labelId = `cd-label-${row.id}`
              const errorId = `cd-error-${row.id}`
              const showError = showErrors && !finished
              return (
                <li
                  key={row.id}
                  ref={(el) => {
                    if (el) rowEls.current.set(row.id, el)
                    else rowEls.current.delete(row.id)
                  }}
                  role="group"
                  aria-labelledby={labelId}
                  data-testid="condition-row"
                  data-kind={row.condition.kind}
                  data-field-id={row.condition.kind === "field" ? row.condition.fieldId : undefined}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 border-b border-border py-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto]"
                >
                  <span id={labelId} className="col-start-1 row-start-1 flex min-h-11 items-center font-semibold text-ink">
                    {name}
                  </span>
                  <div className="col-span-2 col-start-1 row-start-2 flex min-w-0 flex-wrap items-center gap-2 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:min-h-11">
                    <ConditionControls
                      c={row.condition}
                      home={home}
                      onChange={(c) => update(row.id, c)}
                      errorId={showError ? errorId : undefined}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove: ${removeName}`}
                    onClick={() => remove(row.id)}
                    className={`${ICON_BUTTON} col-start-2 row-start-1 sm:col-start-3`}
                  >
                    <X aria-hidden="true" className="size-5" strokeWidth={1.5} />
                  </button>
                  {showError && (
                    <p id={errorId} role="alert" className="col-span-full row-start-3 m-0 text-base text-red">
                      {rowError(row.condition)}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {rows.length === 0 && !emptyError && <p className="m-0 py-3 text-base text-ink-2">No conditions yet.</p>}
        {emptyError && (
          <p role="alert" className="m-0 py-3 text-base text-red">
            Add at least one condition.
          </p>
        )}
        {generalError && (
          <p role="alert" className="m-0 py-3 text-base text-red">
            Check the conditions and try again.
          </p>
        )}
        {!atMax && (kinds.length > 0 || fieldsToAdd.length > 0) && (
          <div className="pt-3">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button ref={addRef} type="button" data-testid="add-condition" className={BTN_SECONDARY}>
                  <Plus aria-hidden="true" className="size-[18px]" strokeWidth={1.5} />
                  Add a condition
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-72 overflow-y-auto"
                onCloseAutoFocus={(e) => {
                  if (pendingFocus.current) e.preventDefault()
                }}
              >
                {kinds.map((kind) => (
                  <DropdownMenuItem key={kind} className="min-h-11 text-base" onSelect={() => add(kind)}>
                    {KIND_NAMES[kind]}
                  </DropdownMenuItem>
                ))}
                {fieldsToAdd.length > 0 && (
                  <>
                    <DropdownMenuLabel className="text-sm text-ink-2">{FIELD_WORDS.group}</DropdownMenuLabel>
                    {fieldsToAdd.map((def) => (
                      <DropdownMenuItem key={def.id} className="min-h-11 text-base" onSelect={() => addField(def)}>
                        {def.label}
                      </DropdownMenuItem>
                    ))}
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
        {atMax && (
          <p className="m-0 pt-3 text-sm/5 text-ink-2">
            {words?.atMost?.(MAX_CONDITIONS) ?? `That is the most a report can hold (${MAX_CONDITIONS}).`}
          </p>
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-2 pt-2">
        <button type="button" className={BTN_TEXT} onClick={() => onOpenChange(false)}>
          Cancel
        </button>
        <button type="button" data-testid="conditions-submit" className={BTN_PRIMARY} onClick={submit}>
          {words?.submit ?? "Show these people"}
        </button>
      </div>
    </>
  )
}
