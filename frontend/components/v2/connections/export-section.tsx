"use client"

import * as React from "react"
import { toast } from "sonner"

import { BTN_SECONDARY, LINK_FOCUS } from "@/components/v2/home/home-utils"

const EXPORTS = [
  { type: "donors", label: "Donors" },
  { type: "donations", label: "Gifts" },
  { type: "interactions", label: "Touchpoints" },
] as const

type ExportType = (typeof EXPORTS)[number]["type"]

function filenameFrom(res: Response, fallback: string): string {
  const match = res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)
  return match?.[1] ?? fallback
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string; message?: string }
    return body.message ?? body.error ?? "Please try again."
  } catch {
    return "Please try again."
  }
}

const LIMIT_MESSAGE = "You have asked three times this hour. Try again later, or download the files one at a time."

/** "Your data is yours": the emailed export and the three single-file downloads, as `settings-data-export.tsx` does them. */
export function ExportSection({ userEmail }: { userEmail: string | null }) {
  const [emailing, setEmailing] = React.useState(false)
  const [downloading, setDownloading] = React.useState<ExportType | null>(null)
  const [result, setResult] = React.useState<{ kind: "sent" } | { kind: "failed"; message: string } | null>(null)

  async function emailAll() {
    setEmailing(true)
    setResult(null)
    try {
      const res = await fetch("/api/account/export", { method: "POST" })
      if (res.status === 429) {
        setResult({ kind: "failed", message: LIMIT_MESSAGE })
        return
      }
      if (!res.ok) {
        // 503 (email not configured) and everything else: the server's own words, as v1 shows them.
        setResult({ kind: "failed", message: await errorMessage(res) })
        return
      }
      setResult({ kind: "sent" })
    } catch {
      setResult({ kind: "failed", message: "Check your connection and try again." })
    } finally {
      setEmailing(false)
    }
  }

  async function download(type: ExportType) {
    setDownloading(type)
    try {
      const res = await fetch(`/api/export?type=${type}`)
      if (!res.ok) {
        toast.error("Export failed", { description: await errorMessage(res) })
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = filenameFrom(res, `vantage-${type}.csv`)
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch {
      toast.error("Export failed", { description: "Check your connection and try again." })
    } finally {
      setDownloading(null)
    }
  }

  return (
    <section aria-labelledby="connections-data" className="flex flex-col gap-3">
      <h2 id="connections-data" className="m-0 text-xl leading-7 font-bold">
        Your data is yours
      </h2>
      <p className="m-0 max-w-[62ch]">No contract. Leave any time, and take your donors, gifts and touchpoints with you.</p>
      <div className="flex flex-col items-start gap-2">
        <button type="button" className={BTN_SECONDARY} disabled={emailing} onClick={() => void emailAll()}>
          Export your data
        </button>
        <div aria-live="polite" className="min-w-0">
          {result?.kind === "sent" && (
            <p className="m-0 break-words text-ink-2">On its way to {userEmail ?? "your email address"}.</p>
          )}
        </div>
        {result?.kind === "failed" && (
          <p role="alert" className="m-0 max-w-[62ch] break-words text-red">
            {result.message}
          </p>
        )}
        <ul className="m-0 flex list-none flex-wrap items-center gap-x-2 p-0">
          {EXPORTS.map(({ type, label }, i) => (
            <li key={type} className="flex items-center gap-2">
              {i > 0 && (
                <span aria-hidden="true" className="text-ink-2">
                  ·
                </span>
              )}
              <button
                type="button"
                className={`${LINK_FOCUS} inline-flex h-11 items-center font-semibold text-indigo-text underline disabled:cursor-not-allowed disabled:opacity-50`}
                disabled={downloading !== null}
                onClick={() => void download(type)}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
