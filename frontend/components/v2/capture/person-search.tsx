"use client"

import * as React from "react"

import { searchDonors, type SearchDonorResult } from "@/app/actions/search"
import { INPUT } from "@/components/v2/donor/edit-donor-dialog"

const MAX_RESULTS = 8
const DEBOUNCE_MS = 200

interface PersonSearchProps {
  /** Called with the chosen person's id. Resolves false when the person could not be loaded. */
  onPick: (personId: string) => Promise<boolean>
  /** Keeps ids of several searches on one screen apart. */
  idPrefix: string
}

/** "Find a person": the existing donor search, as a labelled combobox. Adding a new person is not offered. */
export function PersonSearch({ onPick, idPrefix }: PersonSearchProps) {
  const inputId = `${idPrefix}-find`
  const listId = `${idPrefix}-results`
  const [query, setQuery] = React.useState("")
  const [results, setResults] = React.useState<SearchDonorResult[]>([])
  /** The words the last finished search was for, so "no one" is only said once it is known. */
  const [searched, setSearched] = React.useState("")
  const [active, setActive] = React.useState(0)
  const [busy, setBusy] = React.useState(false)
  const [failed, setFailed] = React.useState(false)

  React.useEffect(() => {
    const q = query.trim()
    if (q === "") {
      void Promise.resolve().then(() => {
        setResults([])
        setSearched("")
      })
      return
    }
    let stale = false
    const timer = setTimeout(() => {
      searchDonors(q)
        .then((found) => {
          if (stale) return
          setResults(found.slice(0, MAX_RESULTS))
          setSearched(q)
          setActive(0)
        })
        .catch(() => {
          if (stale) return
          setResults([])
          setSearched(q)
        })
    }, DEBOUNCE_MS)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query])

  async function pick(result: SearchDonorResult) {
    if (busy) return
    setBusy(true)
    setFailed(false)
    let ok = false
    try {
      ok = await onPick(result.id)
    } catch {
      ok = false
    }
    setBusy(false)
    if (!ok) setFailed(true)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (results.length === 0) return
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setActive((i) => (i + 1) % results.length)
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setActive((i) => (i - 1 + results.length) % results.length)
    } else if (e.key === "Enter") {
      e.preventDefault()
      e.stopPropagation()
      void pick(results[Math.min(active, results.length - 1)])
    }
  }

  const q = query.trim()
  const noOne = results.length === 0 && q !== "" && searched === q
  const activeId = results.length > 0 ? `${listId}-${Math.min(active, results.length - 1)}` : undefined

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={inputId} className="font-semibold text-ink">
        Find a person
      </label>
      <input
        id={inputId}
        type="text"
        role="combobox"
        aria-expanded={results.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        autoComplete="off"
        placeholder="Search by name"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setFailed(false)
        }}
        onKeyDown={onKeyDown}
        disabled={busy}
        className={INPUT}
      />
      {failed && (
        <p role="alert" className="m-0 text-base text-red">
          Couldn&apos;t load that person. Try again.
        </p>
      )}
      {noOne && (
        <p role="status" className="m-0 text-base text-ink-2">
          No one by that name.
        </p>
      )}
      <ul
        id={listId}
        role="listbox"
        aria-label="People found"
        hidden={results.length === 0}
        className="m-0 flex list-none flex-col overflow-hidden rounded-xl border border-border p-0"
      >
        {results.map((r, i) => (
          <li
            key={r.id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            onMouseEnter={() => setActive(i)}
            onClick={() => void pick(r)}
            className={`flex min-h-11 cursor-pointer items-center px-3 py-2 break-words text-ink ${i > 0 ? "border-t border-border" : ""} ${i === active ? "bg-indigo-soft" : "hover:bg-surface-2"}`}
          >
            {r.display_name?.trim() || "Unknown"}
          </li>
        ))}
      </ul>
    </div>
  )
}
