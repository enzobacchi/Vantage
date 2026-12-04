"use client"

import * as React from "react"

import { Checkbox } from "@/components/ui/checkbox"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { INPUT } from "@/components/v2/mailings/shared"
import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import type { Audience, AudiencePerson, AudiencePreview } from "@/lib/mailings/types"

const PAGE = 200

interface AudiencePeopleSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  preview: AudiencePreview
  audience: Audience
  onChange: (audience: Audience) => void
}

/** "See who they are": everyone the email would go to, with a tick-box each. Unticking leaves that person out. */
export function AudiencePeopleSheet({ open, onOpenChange, preview, audience, onChange }: AudiencePeopleSheetProps) {
  const [query, setQuery] = React.useState("")
  const [shown, setShown] = React.useState(PAGE)

  const excluded = React.useMemo(() => new Set(audience.excludedDonorIds), [audience.excludedDonorIds])
  const everyone = React.useMemo(() => {
    const seen = new Set<string>()
    const all: AudiencePerson[] = []
    for (const p of [...preview.people, ...preview.excluded]) {
      if (seen.has(p.key)) continue
      seen.add(p.key)
      all.push(p)
    }
    return all.sort((a, b) => a.name.localeCompare(b.name))
  }, [preview])

  const needle = query.trim().toLowerCase()
  const matches = needle
    ? everyone.filter((p) => p.name.toLowerCase().includes(needle) || p.email.toLowerCase().includes(needle))
    : everyone
  const visible = matches.slice(0, shown)
  const isOut = (p: AudiencePerson) => p.donorIds.length > 0 && p.donorIds.every((id) => excluded.has(id))

  function toggle(person: AudiencePerson, include: boolean) {
    const ids = new Set(audience.excludedDonorIds)
    for (const id of person.donorIds) {
      if (include) ids.delete(id)
      else ids.add(id)
    }
    onChange({ ...audience, excludedDonorIds: Array.from(ids) })
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-md" data-testid="audience-people">
        <div className="flex flex-col gap-2 px-6 pt-6 pb-4">
          <SheetTitle className="text-xl leading-7 font-bold">Who they are</SheetTitle>
          <SheetDescription className="text-base text-ink-2">
            Untick a person to leave them out of this email.
          </SheetDescription>
          <label htmlFor="audience-search" className="sr-only">
            Search by name or address
          </label>
          <input
            id="audience-search"
            type="search"
            value={query}
            placeholder="Search by name or address"
            onChange={(e) => {
              setQuery(e.target.value)
              setShown(PAGE)
            }}
            className={INPUT}
            autoComplete="off"
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
          {matches.length === 0 ? (
            <p className="m-0 text-ink-2">{needle ? "Nobody matches that search." : "Nobody to show."}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col border-b border-border p-0">
              {visible.map((p) => {
                const id = `person-${p.key}`
                const tickable = p.donorIds.length > 0
                return (
                  <li key={p.key} className="flex min-h-11 items-center gap-3 border-t border-border py-2">
                    {tickable ? (
                      <Checkbox
                        id={id}
                        checked={!isOut(p)}
                        onCheckedChange={(v) => toggle(p, v === true)}
                        className="size-5 shrink-0"
                      />
                    ) : (
                      <span aria-hidden="true" className="size-5 shrink-0" />
                    )}
                    <label htmlFor={tickable ? id : undefined} className={`flex min-w-0 flex-col ${tickable ? "cursor-pointer" : ""}`}>
                      <span className="font-semibold break-words">{p.name}</span>
                      <span className="text-sm leading-5 break-all text-ink-2">
                        {p.email}
                        {tickable ? "" : " · added by hand"}
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
          {matches.length > shown && (
            <div className="pt-4">
              <button type="button" className={BTN_SECONDARY} onClick={() => setShown((n) => n + PAGE)}>
                Show more
              </button>
              <p className="m-0 pt-2 text-sm leading-5 text-ink-2 tabular-nums">
                Showing {visible.length.toLocaleString("en-US")} of {matches.length.toLocaleString("en-US")}.
              </p>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
