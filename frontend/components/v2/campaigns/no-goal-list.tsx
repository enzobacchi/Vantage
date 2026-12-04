"use client"

import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { noGoalLine } from "@/lib/campaigns/format"
import type { Campaign, IsoDate } from "@/lib/campaigns/types"

interface NoGoalListProps {
  campaigns: Campaign[]
  today: IsoDate
  onSetGoal: (campaign: Campaign) => void
}

export function NoGoalList({ campaigns, today, onSetGoal }: NoGoalListProps) {
  return (
    <section aria-labelledby="campaign-no-goal-heading" className="flex flex-col gap-4">
      <h2 id="campaign-no-goal-heading" className="m-0 text-xl leading-7 font-bold">
        No goal yet
      </h2>
      <ul className="m-0 flex list-none flex-col border-b border-border p-0">
        {campaigns.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border py-3">
            <div className="flex min-w-0 flex-[1_1_220px] flex-col">
              <span className="font-semibold break-words">{c.name}</span>
              <span className="text-sm leading-5 text-ink-2 tabular-nums">{noGoalLine(c, today)}</span>
            </div>
            <button
              type="button"
              onClick={() => onSetGoal(c)}
              aria-label={`Set a goal for ${c.name}`}
              className={BTN_SECONDARY}
            >
              Set a goal
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
