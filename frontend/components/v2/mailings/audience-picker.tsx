"use client"

import Link from "next/link"
import * as React from "react"

import { BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { AudiencePeopleSheet } from "@/components/v2/mailings/audience-people-sheet"
import { ExtraAddresses } from "@/components/v2/mailings/extra-addresses"
import { INPUT, localIsoDate } from "@/components/v2/mailings/shared"
import { countSentence, emptySentence, leftOutSentence, quickRange } from "@/lib/mailings/audience"
import { capSentence, monthSentence, trialAllowanceSentence, type MailingLimits } from "@/lib/mailings/caps"
import type { Audience, AudienceGroup, AudienceKind, AudienceOptions, AudiencePreview } from "@/lib/mailings/types"

export type AudienceState =
  | { kind: "none" }
  | { kind: "loading"; previous: AudiencePreview | null }
  | { kind: "ready"; preview: AudiencePreview }
  | { kind: "problem"; reason: "report_too_large" | "not_found" | "invalid" }
  | { kind: "error" }

interface Choice {
  kind: AudienceKind | null
  from: string
  to: string
  tagId: string
  userId: string
  reportId: string
}

const KINDS: Array<{ kind: AudienceKind; label: string }> = [
  { kind: "everyone", label: "Everyone with an email address" },
  { kind: "gave_between", label: "People who gave between two dates" },
  { kind: "tag", label: "People with a tag" },
  { kind: "owner", label: "People a teammate looks after" },
  { kind: "gave_last_year_not_this", label: "People who gave last year and not yet this year" },
  { kind: "major_gifts", label: "The Major gifts list" },
  { kind: "report", label: "A saved report" },
]

export const PROBLEM_TEXT = {
  report_too_large: "That report matches more than 5,000 people. Narrow it in Reports, then choose it again.",
  not_found: "That choice is no longer there. Pick another.",
  invalid: "Choose who it goes to again.",
} as const

function choiceOf(group: AudienceGroup | null): Choice {
  const blank: Choice = { kind: null, from: "", to: "", tagId: "", userId: "", reportId: "" }
  if (!group) return blank
  switch (group.kind) {
    case "gave_between":
      return { ...blank, kind: group.kind, from: group.from, to: group.to }
    case "tag":
      return { ...blank, kind: group.kind, tagId: group.tagId }
    case "owner":
      return { ...blank, kind: group.kind, userId: group.userId }
    case "report":
      return { ...blank, kind: group.kind, reportId: group.reportId }
    default:
      return { ...blank, kind: group.kind }
  }
}

/** The group a choice makes once it has everything it needs; null until then. */
function groupOf(c: Choice): AudienceGroup | null {
  switch (c.kind) {
    case null:
      return null
    case "gave_between":
      return c.from && c.to && c.from <= c.to ? { kind: "gave_between", from: c.from, to: c.to } : null
    case "tag":
      return c.tagId ? { kind: "tag", tagId: c.tagId } : null
    case "owner":
      return c.userId ? { kind: "owner", userId: c.userId } : null
    case "report":
      return c.reportId ? { kind: "report", reportId: c.reportId } : null
    default:
      return { kind: c.kind }
  }
}

/** What a choice still needs, in words; null when it is complete. */
function missingOf(c: Choice): string | null {
  switch (c.kind) {
    case "gave_between":
      if (!c.from || !c.to) return "Choose both dates."
      return c.from > c.to ? "The first date must not be after the last." : null
    case "tag":
      return c.tagId ? null : "Choose a tag."
    case "owner":
      return c.userId ? null : "Choose a teammate."
    case "report":
      return c.reportId ? null : "Choose a report."
    default:
      return null
  }
}

interface SelectFieldProps {
  id: string
  label: string
  value: string
  placeholder: string
  options: Array<{ id: string; name: string }>
  onChange: (value: string) => void
}

function SelectField({ id, label, value, placeholder, options, onChange }: SelectFieldProps) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className="font-semibold text-ink">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={INPUT}>
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </div>
  )
}

interface AudiencePickerProps {
  audience: Audience
  onChange: (audience: Audience) => void
  options: AudienceOptions
  viewerId: string
  state: AudienceState
  sentThisMonth: number
  limits: MailingLimits
  onRetry: () => void
}

/** Section 1: the radio list of groups, the count and what is left out, who they are, and added addresses. */
export function AudiencePicker({ audience, onChange, options, viewerId, state, sentThisMonth, limits, onRetry }: AudiencePickerProps) {
  const [choice, setChoice] = React.useState<Choice>(() => choiceOf(audience.group))
  const [peopleOpen, setPeopleOpen] = React.useState(false)
  const name = React.useId()

  function update(next: Choice) {
    setChoice(next)
    const group = groupOf(next)
    if (JSON.stringify(group) === JSON.stringify(audience.group)) return
    // A new group starts with nobody unticked.
    onChange({ ...audience, group, excludedDonorIds: [] })
  }

  const owners = React.useMemo(() => {
    const you = options.owners.filter((o) => o.id === viewerId).map((o) => ({ id: o.id, name: "You" }))
    return [...you, ...options.owners.filter((o) => o.id !== viewerId)]
  }, [options.owners, viewerId])

  const unavailable: Partial<Record<AudienceKind, string>> = {
    tag: options.tags.length === 0 ? "No tags yet." : undefined,
    owner: owners.length === 0 ? "No teammates yet." : undefined,
    report: options.reports.length === 0 ? "No saved reports that can be run again yet." : undefined,
  }

  const missing = missingOf(choice)
  const preview = state.kind === "ready" ? state.preview : state.kind === "loading" ? state.previous : null

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
        <legend className="sr-only">Who it goes to</legend>
        {KINDS.map(({ kind, label }) => {
          const selected = choice.kind === kind
          const reason = unavailable[kind]
          return (
            <div key={kind} className="flex flex-col">
              <label
                className={`flex min-h-11 items-center gap-3 rounded-xl px-2 py-1 text-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo ${
                  reason ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-surface-2"
                }`}
              >
                <input
                  type="radio"
                  name={name}
                  value={kind}
                  checked={selected}
                  disabled={Boolean(reason)}
                  onChange={() => update({ ...choice, kind })}
                  className="size-5 shrink-0 accent-indigo"
                />
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold">{label}</span>
                  {reason && <span className="text-sm leading-5 text-ink-2">{reason}</span>}
                </span>
              </label>
              {selected && kind === "gave_between" && (
                <div className="flex flex-col gap-3 pt-1 pb-2 pl-10">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex min-w-0 flex-col gap-2">
                      <label htmlFor={`${name}-from`} className="font-semibold text-ink">
                        From
                      </label>
                      <input
                        id={`${name}-from`}
                        type="date"
                        value={choice.from}
                        onChange={(e) => update({ ...choice, from: e.target.value })}
                        className={`${INPUT} tabular-nums`}
                      />
                    </div>
                    <div className="flex min-w-0 flex-col gap-2">
                      <label htmlFor={`${name}-to`} className="font-semibold text-ink">
                        To
                      </label>
                      <input
                        id={`${name}-to`}
                        type="date"
                        value={choice.to}
                        onChange={(e) => update({ ...choice, to: e.target.value })}
                        className={`${INPUT} tabular-nums`}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Quick picks">
                    {(
                      [
                        ["last_month", "Last month"],
                        ["this_year", "This year"],
                        ["last_year", "Last year"],
                      ] as const
                    ).map(([pick, text]) => (
                      <button
                        key={pick}
                        type="button"
                        className={BTN_TEXT}
                        onClick={() => update({ ...choice, ...quickRange(pick, localIsoDate()) })}
                      >
                        {text}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {selected && kind === "tag" && (
                <div className="pt-1 pb-2 pl-10">
                  <SelectField
                    id={`${name}-tag`}
                    label="Tag"
                    value={choice.tagId}
                    placeholder="Choose a tag"
                    options={options.tags}
                    onChange={(tagId) => update({ ...choice, tagId })}
                  />
                </div>
              )}
              {selected && kind === "owner" && (
                <div className="pt-1 pb-2 pl-10">
                  <SelectField
                    id={`${name}-owner`}
                    label="Teammate"
                    value={choice.userId}
                    placeholder="Choose a teammate"
                    options={owners}
                    onChange={(userId) => update({ ...choice, userId })}
                  />
                </div>
              )}
              {selected && kind === "report" && (
                <div className="pt-1 pb-2 pl-10">
                  <SelectField
                    id={`${name}-report`}
                    label="Saved report"
                    value={choice.reportId}
                    placeholder="Choose a report"
                    options={options.reports}
                    onChange={(reportId) => update({ ...choice, reportId })}
                  />
                </div>
              )}
            </div>
          )
        })}
      </fieldset>

      <div aria-live="polite" className="flex flex-col gap-1" data-testid="audience-count">
        {choice.kind !== null && missing && <p className="m-0 text-ink-2">{missing}</p>}
        <CountLines state={state} preview={preview} sentThisMonth={sentThisMonth} limits={limits} onRetry={onRetry} />
      </div>

      <div className="flex flex-wrap items-start gap-2">
        <button
          type="button"
          className={BTN_SECONDARY}
          disabled={state.kind !== "ready"}
          onClick={() => setPeopleOpen(true)}
          data-testid="see-who"
        >
          See who they are
        </button>
        <ExtraAddresses audience={audience} onChange={onChange} />
      </div>

      {/* Kept open on the last list while a tick is being counted, so search, place and focus are not lost. */}
      {preview && (
        <AudiencePeopleSheet
          open={peopleOpen}
          onOpenChange={setPeopleOpen}
          preview={preview}
          audience={audience}
          onChange={onChange}
        />
      )}
    </div>
  )
}

function CountLines({
  state,
  preview,
  sentThisMonth,
  limits,
  onRetry,
}: {
  state: AudienceState
  preview: AudiencePreview | null
  sentThisMonth: number
  limits: MailingLimits
  onRetry: () => void
}) {
  if (state.kind === "error") return <SectionError onRetry={onRetry} />
  if (state.kind === "problem") return <p className="m-0 text-red">{PROBLEM_TEXT[state.reason]}</p>
  if (state.kind === "loading" && !preview) return <p className="m-0 text-ink-2">Counting…</p>
  if (!preview) return null

  if (preview.count === 0) {
    const groupSize = preview.leftOut.noEmail + preview.leftOut.invalidEmail + preview.leftOut.optedOut + preview.leftOut.excluded
    return (
      <p className="m-0 tabular-nums">
        {emptySentence({ recipients: [], leftOut: preview.leftOut, overCap: false }, groupSize)}
      </p>
    )
  }
  const left = leftOutSentence(preview.leftOut)
  const cap = capSentence({ count: preview.count, limits })
  // Too many for one email says it all; the month is only worth a line when the group would fit.
  const month = cap ? null : monthSentence(sentThisMonth, preview.count, limits)
  const allowance = trialAllowanceSentence(sentThisMonth, limits)
  return (
    <>
      <p className={`m-0 text-lg font-semibold tabular-nums ${state.kind === "loading" ? "opacity-60" : ""}`}>
        {countSentence(preview.count)}
      </p>
      {left && <p className="m-0 text-ink-2 tabular-nums">{left}</p>}
      {cap && <p className="m-0 text-red">{cap}</p>}
      {month && <p className="m-0 text-red tabular-nums">{month}</p>}
      {allowance && !cap && !month && (
        <p className="m-0 text-ink-2 tabular-nums" data-testid="mailing-trial-allowance">
          {allowance}
        </p>
      )}
      {limits.trial && (cap || month) && (
        <Link prefetch={false} href="/settings?tab=billing" className={`${LINK_FOCUS} w-fit font-semibold text-indigo-text underline`}>
          Choose a plan
        </Link>
      )}
    </>
  )
}
