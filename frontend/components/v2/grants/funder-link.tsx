"use client"

import * as React from "react"

import { INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { FieldError } from "@/components/v2/grants/shared"

export interface LinkedDonor {
  id: string
  name: string
}

interface DonorHit {
  id: string
  display_name: string | null
}

interface FunderLinkProps {
  linked: LinkedDonor | null
  onChange: (next: LinkedDonor | null) => void
  /** A message about the link (for example, the person is gone). */
  error?: string
}

const MIN_CHARS = 2
const DEBOUNCE_MS = 250

type Status = "idle" | "loading" | "done" | "failed"

/** Optionally ties a grant to the funder's record in Donors: a search over the organisation's people. */
export function FunderLink({ linked, onChange, error }: FunderLinkProps) {
  const [searching, setSearching] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [hits, setHits] = React.useState<DonorHit[]>([])
  const [status, setStatus] = React.useState<Status>("idle")
  const openRef = React.useRef<HTMLButtonElement>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)

  const text = query.trim()
  React.useEffect(() => {
    if (!searching || text.length < MIN_CHARS) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setStatus("loading")
      try {
        const response = await fetch(`/api/donors/search?q=${encodeURIComponent(text)}`, { signal: controller.signal })
        if (!response.ok) throw new Error("search failed")
        const body: unknown = await response.json()
        const list = Array.isArray(body) ? (body as DonorHit[]) : []
        setHits(list.filter((h) => typeof h.id === "string" && typeof h.display_name === "string" && h.display_name !== ""))
        setStatus("done")
      } catch {
        if (controller.signal.aborted) return
        setHits([])
        setStatus("failed")
      }
    }, DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [searching, text])

  function choose(hit: DonorHit) {
    onChange({ id: hit.id, name: hit.display_name ?? "" })
    setSearching(false)
    setQuery("")
    setHits([])
    setStatus("idle")
  }

  const shown = text.length >= MIN_CHARS ? status : "idle"

  return (
    <div className="flex flex-col gap-2">
      {linked ? (
        <p className="m-0 flex flex-wrap items-center gap-x-2 text-ink-2">
          <span>Linked to {linked.name}</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            className={BTN_TEXT}
            onClick={() => {
              onChange(null)
              requestAnimationFrame(() => openRef.current?.focus())
            }}
          >
            Remove link
          </button>
        </p>
      ) : searching ? (
        <div className="flex flex-col gap-2">
          <label htmlFor="grant-donor-search" className="font-semibold text-ink">
            Search Donors
          </label>
          <input
            id="grant-donor-search"
            ref={inputRef}
            type="search"
            autoComplete="off"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={INPUT}
          />
          <div aria-live="polite" className="flex flex-col">
            {shown === "loading" && <p className="m-0 text-ink-2">Searching…</p>}
            {shown === "failed" && <p className="m-0 text-ink-2">Couldn&apos;t search. Try again.</p>}
            {shown === "done" && hits.length === 0 && <p className="m-0 text-ink-2">No one found.</p>}
            {shown === "done" && hits.length > 0 && (
              <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
                {hits.map((h) => (
                  <li key={h.id}>
                    <button
                      type="button"
                      onClick={() => choose(h)}
                      className="flex min-h-11 w-full cursor-pointer items-center rounded-sm px-1 text-left text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
                    >
                      {h.display_name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <button
              type="button"
              className={BTN_TEXT}
              onClick={() => {
                setSearching(false)
                setQuery("")
                requestAnimationFrame(() => openRef.current?.focus())
              }}
            >
              Cancel search
            </button>
          </div>
        </div>
      ) : (
        <div>
          <button
            id="grant-donorId"
            ref={openRef}
            type="button"
            className={BTN_TEXT}
            onClick={() => setSearching(true)}
            aria-describedby={error ? "donorId-error" : undefined}
          >
            Link to someone in Donors
          </button>
        </div>
      )}
      <FieldError field="donorId" message={error} />
    </div>
  )
}
