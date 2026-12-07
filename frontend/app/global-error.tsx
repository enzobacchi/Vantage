"use client"

import "./globals.css"

import { useEffect } from "react"

import {
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  SignedOutShell,
  SignedOutTitle,
  TEXT_LINK,
} from "@/components/v2/signed-out/signed-out-shell"

import { jakarta, lora } from "./fonts"

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error("[GlobalError]", error)
  }, [error])

  return (
    <html lang="en" data-ui="v2" className={`${jakarta.variable} ${lora.variable}`}>
      <body className="font-sans antialiased">
        <SignedOutShell>
          <SignedOutTitle title="Something went wrong">
            It&apos;s on our side, not yours. Try again; if it keeps happening,{" "}
            <a href="mailto:support@vantagedonorai.com" className={TEXT_LINK}>
              write to us
            </a>
            .
          </SignedOutTitle>
          <div className="flex flex-col gap-3">
            <button type="button" onClick={reset} className={PRIMARY_BUTTON}>
              Try again
            </button>
            <a href="/dashboard" className={SECONDARY_BUTTON}>
              Go to Vantage
            </a>
          </div>
          {error.digest && <p className="mt-4 mb-0 text-center text-sm leading-5 text-ink-2">Reference: {error.digest}</p>}
        </SignedOutShell>
      </body>
    </html>
  )
}
