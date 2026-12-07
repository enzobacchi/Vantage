"use client"

import * as React from "react"
import dynamic from "next/dynamic"

import { BTN_TEXT } from "@/components/v2/home/home-utils"

const PointsDialog = dynamic(() => import("@/components/v2/frame-extras/points-dialog").then((m) => m.PointsDialog), {
  ssr: false,
})

export function PointsButton() {
  const [open, setOpen] = React.useState(false)
  const [everOpened, setEverOpened] = React.useState(false)

  return (
    <>
      <button
        type="button"
        data-testid="points-open"
        className={BTN_TEXT}
        onClick={() => {
          setEverOpened(true)
          setOpen(true)
        }}
      >
        Points per touchpoint
      </button>
      {everOpened && <PointsDialog open={open} onOpenChange={setOpen} />}
    </>
  )
}
