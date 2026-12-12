"use client"

import * as React from "react"

import { CSVImportWizard } from "@/components/import/csv-import-wizard"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { day } from "@/lib/connections/format"

/** "Bring in a spreadsheet": the existing import steps, opened in place. */
export function SpreadsheetSection({
  lastAddedAt,
  now,
  timeZone,
  onClosed,
}: {
  /** When the newest spreadsheet gift was added; null when none ever was or the number is not known. */
  lastAddedAt: string | null
  now: Date
  timeZone: string
  onClosed: () => void
}) {
  const [open, setOpen] = React.useState(false)
  // True while a file is being sent: closing then would stop the import partway.
  const [busy, setBusy] = React.useState(false)
  const opener = React.useRef<HTMLButtonElement>(null)
  const steps = React.useRef<HTMLDivElement>(null)
  const wasOpen = React.useRef(false)

  // Focus moves into the steps when they open, and back to the button that opened them.
  React.useEffect(() => {
    if (open) steps.current?.focus()
    else if (wasOpen.current) opener.current?.focus()
    wasOpen.current = open
  }, [open])

  return (
    <section aria-labelledby="connections-spreadsheet" className="flex flex-col gap-3">
      <h2 id="connections-spreadsheet" className="m-0 text-xl leading-7 font-bold">
        Bring in a spreadsheet
      </h2>
      <p className="m-0 max-w-[62ch]">Donors or past gifts from a CSV file, for anything that lives outside these tools.</p>
      {lastAddedAt && <p className="m-0 text-ink-2">Last brought in on {day(lastAddedAt, now, timeZone)}.</p>}
      {open ? (
        <div
          ref={steps}
          tabIndex={-1}
          role="group"
          aria-label="Bring in a spreadsheet"
          className="flex flex-col items-start gap-4 outline-none"
        >
          <button
            type="button"
            className={`${BTN_TEXT} disabled:pointer-events-none disabled:opacity-50`}
            disabled={busy}
            onClick={() => {
              setOpen(false)
              onClosed()
            }}
          >
            Close
          </button>
          <div className="w-full min-w-0">
            <CSVImportWizard onBusyChange={setBusy} />
          </div>
        </div>
      ) : (
        <div>
          <button ref={opener} type="button" className={BTN_SECONDARY} onClick={() => setOpen(true)}>
            Choose a file
          </button>
        </div>
      )}
    </section>
  )
}
