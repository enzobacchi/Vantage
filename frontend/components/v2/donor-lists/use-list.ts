"use client"

import * as React from "react"

import { openListV2 } from "@/app/actions/donor-lists"
import type { ListMeta } from "@/lib/donor-lists/view"
import type { ListChoice } from "@/lib/donors-list/types"

/** What the Donors screen knows about the chosen list. */
export type ListView =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ready"; meta: ListMeta | null; members: ReadonlySet<string>; incomplete: boolean }
  | { status: "attention"; meta: ListMeta }

type Held = { key: string; view: Extract<ListView, { status: "ready" | "attention" }> }

const NONE: ListView = { status: "none" }
const LOADING: ListView = { status: "loading" }

/** What decides who is on the list: the saved list and any unsaved people rule. Columns do not. */
function keyOf(choice: ListChoice | null): string | null {
  if (choice === null) return null
  return `${choice.id ?? "new"}|${choice.criteria === null ? "" : JSON.stringify(choice.criteria)}`
}

type Outcome = { kind: "ok"; view: Held["view"] } | { kind: "gone" } | { kind: "error" }

async function read(choice: ListChoice): Promise<Outcome> {
  if (choice.id === null || choice.criteria !== null) return { kind: "error" }
  try {
    const res = await openListV2({ reportId: choice.id, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
    if (!res.ok) return res.reason === "not_found" ? { kind: "gone" } : { kind: "error" }
    if (res.state === "needs_attention") return { kind: "ok", view: { status: "attention", meta: res.list } }
    return {
      kind: "ok",
      view: { status: "ready", meta: res.list, members: new Set(res.donorIds), incomplete: res.mayBeIncomplete },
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
 */
export function useList(args: {
  choice: ListChoice | null
  listVersion: number
  /** False until the people themselves are loaded (and the remembered choice with them). */
  enabled: boolean
  onGone: (choice: ListChoice) => void
  onFailed: (choice: ListChoice) => void
}): ListView {
  const { choice, listVersion, enabled } = args
  const key = keyOf(choice)
  const [held, setHeld] = React.useState<Held | null>(null)

  const heldRef = React.useRef(held)
  const choiceRef = React.useRef(choice)
  const onGone = React.useRef(args.onGone)
  const onFailed = React.useRef(args.onFailed)
  React.useEffect(() => {
    heldRef.current = held
    choiceRef.current = choice
    onGone.current = args.onGone
    onFailed.current = args.onFailed
  })

  React.useEffect(() => {
    if (!enabled || key === null) return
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
  }, [enabled, key, listVersion])

  if (key === null) return NONE
  return held !== null && held.key === key ? held.view : LOADING
}
