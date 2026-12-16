"use client"

import * as React from "react"

import { openListV2, previewListV2 } from "@/app/actions/donor-lists"
import { peopleKey, type ListMeta } from "@/lib/donor-lists/view"
import type { ListChoice } from "@/lib/donors-list/types"
import type { FieldDef } from "@/lib/reports-v2/fields"

/**
 * What the Donors screen knows about the chosen list. `meta` is null for a list never saved.
 * `fields` is the organisation's own fields as read with a saved list (`openListV2`), null for a
 * list never saved (the screen then has them from the lists picker's read).
 */
export type ListView =
  | { status: "none" }
  | { status: "loading" }
  | {
      status: "ready"
      meta: ListMeta | null
      fields: FieldDef[] | null
      members: ReadonlySet<string>
      incomplete: boolean
    }
  | { status: "attention"; meta: ListMeta | null; fields: FieldDef[] | null }

type HeldView = Extract<ListView, { status: "ready" | "attention" }>
type Held = { key: string; view: HeldView }

const NONE: ListView = { status: "none" }
const LOADING: ListView = { status: "loading" }
const timeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone

type Outcome = { kind: "ok"; view: HeldView } | { kind: "gone" } | { kind: "error" }

/**
 * The stored list (who made it, its columns) comes from `openListV2`; people by conditions that
 * are not saved come from `previewListV2`. A saved list being changed needs both.
 */
async function read(choice: ListChoice): Promise<Outcome> {
  try {
    const [opened, preview] = await Promise.all([
      choice.id === null ? null : openListV2({ reportId: choice.id, timeZone: timeZone() }),
      choice.criteria === null ? null : previewListV2({ criteria: choice.criteria, timeZone: timeZone() }),
    ])
    let meta: ListMeta | null = null
    let fields: FieldDef[] | null = null
    if (opened !== null) {
      if (!opened.ok) return opened.reason === "not_found" ? { kind: "gone" } : { kind: "error" }
      meta = opened.list
      fields = opened.fields
      if (preview === null) {
        if (opened.state === "needs_attention") return { kind: "ok", view: { status: "attention", meta, fields } }
        return {
          kind: "ok",
          view: {
            status: "ready",
            meta,
            fields,
            members: new Set(opened.donorIds),
            incomplete: opened.mayBeIncomplete,
          },
        }
      }
    }
    if (preview === null || !preview.ok) return { kind: "error" }
    if (preview.state === "needs_attention") return { kind: "ok", view: { status: "attention", meta, fields } }
    return {
      kind: "ok",
      view: { status: "ready", meta, fields, members: new Set(preview.donorIds), incomplete: preview.mayBeIncomplete },
    }
  } catch {
    return { kind: "error" }
  }
}

/**
 * Reads the chosen list, and reads it again with every reload of the people (`listVersion`), as
 * the tag's people are. A list that is gone is reported once (`onGone`). A list that could not be
 * read is reported (`onFailed`) only when nothing of it is held yet: a passing error on a later
 * reload keeps the people already showing.
 *
 * `adopt` is for the moment after a save: the same people are now the list `next`, stored as
 * `meta`, so nothing is read again and nothing flickers. `refresh` reads the list again in place
 * (after Rename or Share), keeping what shows meanwhile.
 */
export function useList(args: {
  choice: ListChoice | null
  listVersion: number
  /** False until the people themselves are loaded (and the remembered choice with them). */
  enabled: boolean
  onGone: (choice: ListChoice) => void
  onFailed: (choice: ListChoice) => void
}): { view: ListView; adopt: (next: ListChoice, meta: ListMeta) => void; refresh: () => void } {
  const { choice, listVersion, enabled } = args
  const key = peopleKey(choice)
  const [held, setHeld] = React.useState<Held | null>(null)
  const [nonce, setNonce] = React.useState(0)

  const heldRef = React.useRef(held)
  const choiceRef = React.useRef(choice)
  const onGone = React.useRef(args.onGone)
  const onFailed = React.useRef(args.onFailed)
  /** A key whose people were just adopted: the read its arrival would start is skipped once. */
  const adopted = React.useRef<string | null>(null)
  React.useEffect(() => {
    heldRef.current = held
    choiceRef.current = choice
    onGone.current = args.onGone
    onFailed.current = args.onFailed
  })

  React.useEffect(() => {
    if (!enabled || key === null) return
    if (adopted.current === key) {
      adopted.current = null
      return
    }
    adopted.current = null
    const asked = choiceRef.current
    if (asked === null) return
    let stale = false
    void (async () => {
      const outcome = await read(asked)
      if (stale) return
      if (outcome.kind === "ok") setHeld({ key, view: outcome.view })
      else if (outcome.kind === "gone") onGone.current(asked)
      else if (heldRef.current?.key !== key) onFailed.current(asked)
    })()
    return () => {
      stale = true
    }
  }, [enabled, key, listVersion, nonce])

  const adopt = React.useCallback((next: ListChoice, meta: ListMeta) => {
    const nextKey = peopleKey(next)
    if (nextKey === null) return
    const now = heldRef.current?.view
    if (now?.status !== "ready") return
    adopted.current = nextKey === peopleKey(choiceRef.current) ? null : nextKey
    setHeld({ key: nextKey, view: { ...now, meta } })
  }, [])

  const refresh = React.useCallback(() => setNonce((n) => n + 1), [])

  const view: ListView = key === null ? NONE : held !== null && held.key === key ? held.view : LOADING
  return { view, adopt, refresh }
}
