"use client"

import { CaptureBar } from "@/components/v2/capture-bar"

/** Experience v2 top bar: the capture bar, centred. Not shown under 768px, where the phone bar's Capture button opens the same window. */
export function AppHeaderV2() {
  return (
    <header className="hidden shrink-0 items-center gap-3 border-b border-border bg-background px-4 py-4 md:flex md:px-10">
      <div className="flex min-w-0 flex-1 justify-center">
        <CaptureBar />
      </div>
    </header>
  )
}
