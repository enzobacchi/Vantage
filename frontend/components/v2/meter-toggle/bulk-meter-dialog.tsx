"use client"

import * as React from "react"
import { toast } from "sonner"

import { setDonorMetersV2 } from "@/app/actions/meter-toggle"
import { BulkDialog, RadioList } from "@/components/v2/donors/bulk-dialogs"
import { bulkConfirm, bulkTitle, switchedToast } from "@/lib/meter-toggle/rules"

interface BulkMeterDialogProps {
  donorIds: string[]
  onClose: () => void
  onChanged: () => void
}

const OPTIONS = [
  { value: "on", label: "Turn the meter on" },
  { value: "off", label: "Turn the meter off" },
]

export function BulkMeterDialog({ donorIds, onClose, onChanged }: BulkMeterDialogProps) {
  const [choice, setChoice] = React.useState("on")
  const on = choice === "on"

  async function confirm() {
    const res = await setDonorMetersV2({ donorIds, on })
    if (!res.ok) throw new Error(res.error)
    toast.success(switchedToast(on, donorIds.length))
    onChanged()
    onClose()
  }

  return (
    <BulkDialog
      open
      onOpenChange={(o) => {
        if (!o) onClose()
      }}
      title={bulkTitle(donorIds.length)}
      description="Turning a meter off keeps everything; turning it back on carries on where it was."
      confirmLabel={bulkConfirm(on)}
      onConfirm={confirm}
    >
      <RadioList legend="Meter" name="bulk-meter" options={OPTIONS} value={choice} onChange={setChoice} />
    </BulkDialog>
  )
}
