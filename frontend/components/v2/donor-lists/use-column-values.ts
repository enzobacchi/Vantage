"use client"

import * as React from "react"

import { getColumnValuesV2 } from "@/app/actions/donor-lists"
import { mergeValues, type PageValues } from "@/lib/catalogue/cells"
import type { ColumnId } from "@/lib/catalogue/parts"

const isField = (part: ColumnId): boolean => part.startsWith("field:")

/** Every field column is read as one: the answer is each person's whole set of field answers. */
const key = (part: ColumnId, id: string): string => `${isField(part) ? "fields" : part}:${id}`

/**
 * What a cell holds for a person the answer left out (no longer in the organisation): nothing on
 * record, so the cell shows its dash instead of a bar that never ends.
 */
function withBlanks(read: PageValues, parts: readonly ColumnId[], ids: readonly string[]): PageValues {
  const out: PageValues = { ...read }
  const fill = <T,>(record: Record<string, T> | undefined, blank: T): Record<string, T> => {
    const next = { ...(record ?? {}) }
    for (const id of ids) if (!Object.hasOwn(next, id)) next[id] = blank
    return next
  }
  for (const part of parts) {
    if (part === "lifetime") out.lifetime = fill(read.lifetime, null)
    else if (part === "first_gift") out.first_gift = fill(read.first_gift, null)
    else if (part === "tags") out.tags = fill(read.tags, [] as string[])
    else if (part === "email") out.email = fill(read.email, null)
    else if (part === "phone") out.phone = fill(read.phone, null)
    else if (isField(part)) out.fields = fill(read.fields, {} as Record<string, unknown>)
  }
  return out
}

/**
 * The figures of the columns that are fetched for the rows on screen (Lifetime giving, First
 * gift, Tags, Email, Phone, and the organisation's own fields), read for the rows shown, fifty at a time. Nothing is asked for when
 * `parts` is empty. `version` changes with every reload of the people: figures are then read
 * again, and the older ones stay on screen until they are replaced. A read that fails leaves the
 * bars and is not tried again until the next reload or until the columns asked for change (a
 * failure counts only for the columns it was asked with).
 */
export function useColumnValues(args: {
  rowIds: readonly string[] | null
  /** Only columns that exist: a field column whose field is gone must never be sent. */
  parts: readonly ColumnId[]
  version: number
}): PageValues {
  const { rowIds, parts, version } = args
  const [values, setValues] = React.useState<PageValues>({})
  const epoch = React.useRef(0)
  const seenVersion = React.useRef(version)
  const fresh = React.useRef(new Set<string>())
  const inflight = React.useRef(new Set<string>())
  const failed = React.useRef(new Set<string>())
  /** The columns by content, so an equal array on a re-render is no change. */
  const partsKey = parts.join("\n")
  const seenParts = React.useRef(partsKey)
  /** Bumped when a read asked with older columns fails, so its keys are asked again with today's. */
  const [retry, setRetry] = React.useState(0)

  React.useEffect(() => {
    if (seenVersion.current !== version) {
      seenVersion.current = version
      epoch.current++
      fresh.current.clear()
      inflight.current.clear()
      failed.current.clear()
    }
    if (seenParts.current !== partsKey) {
      seenParts.current = partsKey
      failed.current.clear()
    }
    if (!rowIds || rowIds.length === 0 || parts.length === 0) return

    const wanted = (part: ColumnId, id: string) => {
      const k = key(part, id)
      return !fresh.current.has(k) && !failed.current.has(k) && !inflight.current.has(k)
    }
    const askParts = parts.filter((part) => rowIds.some((id) => wanted(part, id)))
    if (askParts.length === 0) return
    const askIds = rowIds.filter((id) => askParts.some((part) => wanted(part, id)))
    const asked = askParts.flatMap((part) => askIds.map((id) => key(part, id)))
    for (const k of asked) inflight.current.add(k)
    const at = epoch.current
    const askedWith = partsKey

    void (async () => {
      let got: PageValues | null = null
      try {
        const res = await getColumnValuesV2({
          ids: [...askIds],
          parts: [...askParts],
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        })
        if (res.ok) got = res.values
      } catch {
        got = null
      }
      if (at !== epoch.current) return
      for (const k of asked) inflight.current.delete(k)
      if (got === null) {
        // Asked with columns that have changed since (a field column whose field was deleted):
        // not a failure of today's columns, so ask again with them.
        if (askedWith !== seenParts.current) {
          setRetry((n) => n + 1)
          return
        }
        for (const k of asked) failed.current.add(k)
        return
      }
      const read = withBlanks(got, askParts, askIds)
      for (const k of asked) fresh.current.add(k)
      setValues((prev) => mergeValues(prev, read))
    })()
  }, [rowIds, parts, partsKey, version, retry])

  return values
}
