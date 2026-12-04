"use client"

import * as React from "react"
import { X } from "lucide-react"

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { BTN_ICON, TEXTAREA } from "@/components/v2/mailings/shared"
import { MAX_EXTRA_EMAILS } from "@/lib/mailings/caps"
import { parseEmailList } from "@/lib/mailings/links"
import type { Audience } from "@/lib/mailings/types"
import { useReturnFocus } from "@/components/v2/return-focus"

interface ExtraAddressesProps {
  audience: Audience
  onChange: (audience: Audience) => void
}

/** "Add addresses": up to 20 typed or pasted addresses that are not tied to a donor record. */
export function ExtraAddresses({ audience, onChange }: ExtraAddressesProps) {
  const [open, setOpen] = React.useState(false)
  const returnFocus = useReturnFocus()
  const [text, setText] = React.useState("")
  const [message, setMessage] = React.useState<string | null>(null)
  const room = MAX_EXTRA_EMAILS - audience.extraEmails.length

  function add() {
    const { valid, invalid } = parseEmailList(text)
    const have = new Set(audience.extraEmails.map((e) => e.toLowerCase()))
    const fresh = valid.filter((e) => !have.has(e.toLowerCase()))
    if (fresh.length === 0 && invalid.length === 0) {
      setMessage("Type or paste at least one email address.")
      return
    }
    const taken = fresh.slice(0, Math.max(0, room))
    const dropped = fresh.length - taken.length
    if (taken.length > 0) onChange({ ...audience, extraEmails: [...audience.extraEmails, ...taken] })
    if (invalid.length === 0 && dropped === 0) {
      setText("")
      setMessage(null)
      setOpen(false)
      return
    }
    // Keep only what was not added so the person can fix it.
    setText(invalid.join("\n"))
    const parts: string[] = []
    if (invalid.length > 0) parts.push(`${invalid.length === 1 ? "This is not an email address" : "These are not email addresses"}: ${invalid.join(", ")}.`)
    if (dropped > 0) parts.push(`Only ${MAX_EXTRA_EMAILS} addresses can be added. ${dropped} ${dropped === 1 ? "was" : "were"} left out.`)
    setMessage(parts.join(" "))
  }

  function remove(email: string) {
    onChange({ ...audience, extraEmails: audience.extraEmails.filter((e) => e !== email) })
  }

  return (
    <>
      <button
        type="button"
        className={BTN_SECONDARY}
        onClick={() => {
          setMessage(null)
          setOpen(true)
        }}
        data-testid="add-addresses"
      >
        Add addresses
      </button>

      {audience.extraEmails.length > 0 && (
        <ul className="m-0 flex w-full list-none flex-col border-b border-border p-0" aria-label="Added addresses">
          {audience.extraEmails.map((email) => (
            <li key={email} className="flex items-center justify-between gap-2 border-t border-border py-1">
              <span className="min-w-0 break-all">{email}</span>
              <button type="button" className={BTN_ICON} onClick={() => remove(email)}>
                <X aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
                <span className="sr-only">Remove {email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md" {...returnFocus}>
          <DialogHeader>
            <DialogTitle className="text-xl leading-7 font-bold">Add addresses</DialogTitle>
            <DialogDescription className="text-base text-ink-2">
              Type or paste up to {MAX_EXTRA_EMAILS} email addresses, separated by commas, spaces or new lines.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <label htmlFor="extra-addresses" className="font-semibold text-ink">
              Email addresses
            </label>
            <textarea
              id="extra-addresses"
              rows={5}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-invalid={message ? true : undefined}
              aria-describedby={message ? "extra-addresses-error" : undefined}
              className={TEXTAREA}
            />
            {message && (
              <p id="extra-addresses-error" role="alert" className="m-0 text-base text-red">
                {message}
              </p>
            )}
            <p className="m-0 text-sm leading-5 text-ink-2 tabular-nums">
              {audience.extraEmails.length} of {MAX_EXTRA_EMAILS} added.
            </p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={BTN_TEXT} onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="button" className={BTN_SECONDARY} onClick={add} disabled={room <= 0}>
              Add
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
