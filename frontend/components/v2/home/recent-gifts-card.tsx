"use client"

import Link from "next/link"

import { BTN_SECONDARY, BTN_TEXT, LINK_FOCUS, formatMoney } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { useNav } from "@/components/nav-context"
import type { RecentGifts } from "@/lib/home/service"
import { CONNECTIONS_HREF, LOG_GIFT_HREF, recentGiftsEmptyLine } from "@/lib/home/setup"
import { cn } from "@/lib/utils"

interface RecentGiftsCardProps {
  gifts: RecentGifts | null
  onRetry: () => void
  /** null when it could not be read. */
  quickBooksConnected: boolean | null
  /** Owners and admins. */
  canConnectQuickBooks: boolean
}

export function RecentGiftsCard({ gifts, onRetry, quickBooksConnected, canConnectQuickBooks }: RecentGiftsCardProps) {
  const { setActiveView } = useNav()
  return (
    <section
      data-testid="recent-gifts"
      className="flex flex-col gap-4 rounded-[20px] border border-border p-6"
    >
      <div className="flex flex-col gap-0.5">
        <h2 className="m-0 text-lg leading-[26px] font-bold">Arrived in the last 7 days</h2>
        {gifts && gifts.count > 0 && (
          <p className="m-0 text-ink-2 tabular-nums">
            {gifts.count} {gifts.count === 1 ? "gift" : "gifts"} · {formatMoney(gifts.total)}
          </p>
        )}
      </div>
      {gifts === null ? (
        <SectionError onRetry={onRetry} />
      ) : gifts.count === 0 ? (
        <div data-testid="recent-gifts-empty" className="flex flex-col gap-3">
          <p className="m-0 text-ink-2">{recentGiftsEmptyLine(quickBooksConnected)}</p>
          {quickBooksConnected === false && (
            <div className="flex flex-wrap gap-2">
              {canConnectQuickBooks && (
                <Link prefetch={false} href={CONNECTIONS_HREF} className={BTN_SECONDARY}>
                  Connect QuickBooks
                </Link>
              )}
              <Link prefetch={false} href={LOG_GIFT_HREF} className={BTN_SECONDARY}>
                Add a gift by hand
              </Link>
            </div>
          )}
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col border-b border-border p-0">
          {gifts.top.map((g) => (
            <li key={g.donationId} className="flex justify-between gap-3 border-t border-border py-1">
              <div className="min-w-0">
                {g.donorId ? (
                  <Link
                    prefetch={false}
                    href={`/dashboard/donors/${g.donorId}`}
                    className={cn(LINK_FOCUS, "inline-flex min-h-11 items-center font-semibold hover:underline")}
                  >
                    {g.donorName ?? "Unknown donor"}
                  </Link>
                ) : (
                  <div className="py-2.5 font-semibold">{g.donorName ?? "Unknown donor"}</div>
                )}
                <div className="-mt-2 pb-2 text-sm leading-5 text-ink-2">
                  {[g.method, g.source, g.campaign].filter((v): v is string => Boolean(v)).join(" · ")}
                </div>
              </div>
              <span className="shrink-0 py-2.5 font-semibold tabular-nums">{formatMoney(g.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex">
        <button type="button" onClick={() => setActiveView("donations")} className={cn(BTN_TEXT, "-ml-2")}>
          See all giving
        </button>
      </div>
    </section>
  )
}
