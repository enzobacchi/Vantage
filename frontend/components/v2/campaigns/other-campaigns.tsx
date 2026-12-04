"use client"

import * as React from "react"
import { Check } from "lucide-react"

import { ProgressBar } from "@/components/v2/campaigns/progress-bar"
import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { amountsLine, otherStatus } from "@/lib/campaigns/format"
import { phaseOf } from "@/lib/campaigns/status"
import type { Campaign, IsoDate } from "@/lib/campaigns/types"
import { cn } from "@/lib/utils"

const FINISHED_SHOWN = 6

interface OtherCampaignsProps {
  campaigns: Campaign[]
  today: IsoDate
  onOpen: (id: string) => void
}

export function OtherCampaigns({ campaigns, today, onOpen }: OtherCampaignsProps) {
  const [all, setAll] = React.useState(false)

  const visible = React.useMemo(() => {
    if (all) return { list: campaigns, hidden: 0 }
    let finished = 0
    const list: Campaign[] = []
    let hidden = 0
    for (const c of campaigns) {
      if (phaseOf(c, today) === "finished") {
        finished += 1
        if (finished > FINISHED_SHOWN) {
          hidden += 1
          continue
        }
      }
      list.push(c)
    }
    return { list, hidden }
  }, [all, campaigns, today])

  return (
    <section aria-labelledby="campaign-others-heading" className="flex flex-col gap-4">
      <h2 id="campaign-others-heading" className="m-0 text-xl leading-7 font-bold">
        Other campaigns
      </h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-4">
        {visible.list.map((c) => {
          const status = otherStatus(c, today)
          const amounts = amountsLine(c)
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onOpen(c.id)}
              className={cn(
                "flex min-w-0 cursor-pointer flex-col items-stretch gap-3 rounded-[20px] border-0 bg-surface p-5 text-left text-ink",
                "transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"
              )}
            >
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-lg leading-6 font-bold break-words">{c.name}</span>
                <span className="text-sm leading-5 text-ink-2">
                  {status.text}
                  {status.goalMet && (
                    <span className="inline-flex items-center gap-1 font-semibold text-green">
                      {", "}
                      <Check aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
                      goal met
                    </span>
                  )}
                </span>
              </span>
              {c.goal !== null && <ProgressBar campaign={c} />}
              <span className="text-sm leading-5 tabular-nums">
                <span className="font-semibold">{amounts.raised}</span>
                {amounts.rest && <span className="text-ink-2"> {amounts.rest}</span>}
              </span>
            </button>
          )
        })}
      </div>
      {visible.hidden > 0 && (
        <div className="flex">
          <button type="button" onClick={() => setAll(true)} className={cn(BTN_TEXT, "-ml-2")}>
            Show {visible.hidden.toLocaleString("en-US")} earlier {visible.hidden === 1 ? "campaign" : "campaigns"}
          </button>
        </div>
      )}
    </section>
  )
}
