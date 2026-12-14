"use client"

import * as React from "react"

import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { barRegionLabel, LIST_WORDS } from "@/lib/donor-lists/words"

/**
 * The row a chosen list takes in place of the suggestions: one quiet line on the left, the
 * list's controls on the right, and any notes under it. No button here is filled: Open profile
 * stays the page's one.
 */
export function ListBar(props: {
  name: string
  /** "Made by you · Only me", "Not saved yet", "Changed, not saved"; empty while the list loads. */
  line: string
  /** Lines under the bar: the list may be incomplete, a column was left out. */
  notes: string[]
  onShowEveryone: () => void
  /** Columns, the save button and More, in that order. */
  children?: React.ReactNode
}) {
  return (
    <div role="region" aria-label={barRegionLabel(props.name)} data-testid="list-bar" className="flex flex-col gap-1">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p data-testid="list-bar-line" className="m-0 text-sm/5 text-ink-2 max-md:w-full">
          {props.line}
        </p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {props.children}
          <button type="button" data-testid="list-show-everyone" onClick={props.onShowEveryone} className={BTN_TEXT}>
            {LIST_WORDS.showEveryone}
          </button>
        </div>
      </div>
      {props.notes.map((note) => (
        <p key={note} data-testid="list-note" className="m-0 text-sm/5 text-ink-2">
          {note}
        </p>
      ))}
    </div>
  )
}
