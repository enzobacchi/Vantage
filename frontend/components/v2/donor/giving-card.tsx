"use client"

import * as React from "react"
import Link from "next/link"

import type { Section } from "@/app/actions/home"
import { LINK_FOCUS } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { V2_MENU } from "@/lib/app-shell"
import { money } from "@/lib/donor-profile/format"
import type { GivingView } from "@/lib/donor-profile/types"

const CARD = "flex flex-col gap-[18px] rounded-[20px] border border-border p-6 md:p-7"
const TITLE = "m-0 text-lg leading-[26px] font-bold"
const ROW = "flex justify-between gap-4 border-t border-border py-3"

const MAJOR_GIFTS_HREF = V2_MENU.main.flat().find((item) => item.id === "major-gifts")?.href ?? "/dashboard/pipeline"

export function GivingCard({ giving, onRetry }: { giving: Section<GivingView>; onRetry: () => void }) {
  const headingId = React.useId()
  if (!giving.ok) {
    return (
      <section aria-labelledby={headingId} data-testid="giving" className={CARD}>
        <h2 id={headingId} className={TITLE}>
          Giving
        </h2>
        <SectionError onRetry={onRetry} />
      </section>
    )
  }
  const g = giving.data
  const hasRows = g.lastGift !== null || g.usuallyGives !== null || g.openAsks.length > 0 || g.pledges.length > 0

  return (
    <section aria-labelledby={headingId} data-testid="giving" className={CARD}>
      <h2 id={headingId} className={TITLE}>
        Giving
      </h2>
      {g.giftCount === 0 ? (
        <p className="m-0 text-ink-2">No gifts have arrived yet.</p>
      ) : (
        <div className="flex flex-col gap-1">
          <p data-testid="giving-total" className="m-0 text-[32px]/[40px] font-bold tabular-nums">
            {money(g.total)}
          </p>
          {g.spanLine !== null && (
            <p data-testid="giving-span" className="m-0 text-ink-2">
              {g.spanLine}
            </p>
          )}
        </div>
      )}
      {g.giftCount > 0 && g.bars.length > 0 && (
        <div role="img" aria-label={g.barsSummary ?? undefined} className="flex items-end gap-1.5 sm:gap-2">
          {g.bars.map((bar) => (
            <div key={bar.year} data-testid="giving-bar" aria-hidden="true" className="flex min-w-0 flex-1 flex-col">
              <span
                className={`pb-1 text-center text-sm tabular-nums max-sm:text-xs ${bar.current ? "font-bold text-ink" : "text-ink-2"}`}
              >
                {bar.label}
              </span>
              <div className="flex h-24 items-end">
                <div
                  className={`w-full rounded-t-md bg-indigo ${bar.current ? "" : "opacity-55"}`}
                  style={{ height: `${bar.heightPct}%` }}
                />
              </div>
              <span
                className={`border-t border-border pt-1 text-center text-sm tabular-nums max-sm:text-xs ${
                  bar.current ? "font-semibold text-ink" : "text-ink-3"
                }`}
              >
                {bar.year}
              </span>
            </div>
          ))}
        </div>
      )}
      {hasRows && (
        <dl className="m-0 flex flex-col">
          {g.lastGift !== null && (
            <div className={ROW}>
              <dt className="text-ink-2">Last gift</dt>
              <dd className="m-0 text-right font-semibold">{g.lastGift}</dd>
            </div>
          )}
          {g.usuallyGives !== null && (
            <div className={ROW} data-testid="giving-usually">
              <dt className="text-ink-2">Usually gives</dt>
              <dd className="m-0 text-right font-semibold">{g.usuallyGives}</dd>
            </div>
          )}
          {g.openAsks.map((ask) => (
            <div key={ask.id} className={ROW}>
              <dt className="text-ink-2">Open ask</dt>
              <dd className="m-0 text-right font-semibold">
                <Link
                  prefetch={false}
                  href={MAJOR_GIFTS_HREF}
                  // Under 768px `after` gives the link a 44px-tall target.
                  className={`${LINK_FOCUS} text-indigo-text max-md:relative max-md:inline-block max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-2.5 max-md:after:content-['']`}
                >
                  {ask.label}
                </Link>
              </dd>
            </div>
          ))}
          {g.pledges.map((pledge) => (
            <div key={pledge.id} className={ROW}>
              <dt className="text-ink-2">Pledge</dt>
              <dd className="m-0 text-right font-semibold">{pledge.label}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
