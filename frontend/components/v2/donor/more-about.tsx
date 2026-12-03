"use client"

import * as React from "react"
import { ChevronDown } from "lucide-react"

import { DonorCustomFieldsCard } from "@/components/donors/donor-custom-fields-card"
import { DonorPledgesCard } from "@/components/donors/donor-pledges-card"
import { DonorTagsCard } from "@/components/donors/donor-tags-card"
import { LINK_FOCUS } from "@/components/v2/home/home-utils"
import type { ProfileDonor } from "@/lib/donor-profile/types"

export function MoreAbout({ donor, onChanged }: { donor: ProfileDonor; onChanged: () => void }) {
  const [open, setOpen] = React.useState(false)
  const regionId = React.useId()

  return (
    <div className="flex flex-col gap-6">
      <button
        type="button"
        data-testid="more-about"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen((o) => !o)}
        className={`${LINK_FOCUS} flex h-11 w-full items-center justify-between gap-2 rounded-none border-t border-border text-left font-semibold text-ink`}
      >
        <span>More about {donor.shortName}</span>
        <ChevronDown
          aria-hidden="true"
          size={18}
          strokeWidth={1.75}
          className={`shrink-0 transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
        />
      </button>
      <div id={regionId} role="region" aria-label={`More about ${donor.shortName}`} hidden={!open}>
        {open && (
          <div className="flex flex-col gap-6">
            {/* The wrappers only name each card for the browser test; the cards themselves are v1's, unchanged. */}
            <div data-testid="more-tags">
              <DonorTagsCard donorId={donor.id} />
            </div>
            <div data-testid="more-pledges">
              <DonorPledgesCard donorId={donor.id} />
            </div>
            <div data-testid="more-custom-fields">
              <DonorCustomFieldsCard donorId={donor.id} values={donor.customFields ?? {}} onSaved={onChanged} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
