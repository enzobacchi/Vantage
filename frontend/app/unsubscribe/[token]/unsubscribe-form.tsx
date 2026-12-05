"use client"

import { useState, useTransition } from "react"

import { resubscribe, unsubscribe } from "./actions"

/**
 * The question and its answer, swapped in place. Shows only the
 * organisation's name; nothing about the person.
 */
export function UnsubscribeForm({
  token,
  orgName,
  initiallyOut,
  canResubscribe,
}: {
  token: string
  orgName: string
  initiallyOut: boolean
  canResubscribe: boolean
}) {
  const [out, setOut] = useState(initiallyOut)
  const [mayResubscribe, setMayResubscribe] = useState(canResubscribe)
  const [announce, setAnnounce] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const onUnsubscribe = () => {
    setProblem(null)
    startTransition(async () => {
      const r = await unsubscribe(token)
      if (r.ok) {
        setOut(true)
        setMayResubscribe(true)
        setAnnounce(`Done. You will not get group emails from ${orgName}.`)
      } else {
        setProblem("That didn't work. Try again in a moment.")
      }
    })
  }

  const onResubscribe = () => {
    setProblem(null)
    startTransition(async () => {
      const r = await resubscribe(token)
      if (r.ok) {
        setOut(false)
        setAnnounce(`You will get group emails from ${orgName} again.`)
      } else {
        setProblem("That didn't work. Try again in a moment.")
      }
    })
  }

  return (
    <div className="space-y-6">
      {out ? (
        <div className="space-y-4">
          <h1 className="text-xl font-semibold text-foreground">Done. You will not get group emails from {orgName}.</h1>
          {mayResubscribe && (
            <button
              type="button"
              onClick={onResubscribe}
              disabled={pending}
              className="inline-flex min-h-11 items-center rounded-md px-1 text-sm font-medium text-foreground underline underline-offset-4 outline-none hover:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50"
            >
              Subscribe again
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <h1 className="text-xl font-semibold text-foreground">Stop group emails from {orgName}?</h1>
          <p className="text-sm text-muted-foreground">You will still get receipts and personal replies.</p>
          <button
            type="button"
            onClick={onUnsubscribe}
            disabled={pending}
            className="inline-flex h-11 w-full items-center justify-center rounded-md bg-primary px-6 text-sm font-medium text-primary-foreground shadow-sm outline-none hover:bg-primary/90 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 sm:w-auto"
          >
            Unsubscribe
          </button>
        </div>
      )}
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
    </div>
  )
}
