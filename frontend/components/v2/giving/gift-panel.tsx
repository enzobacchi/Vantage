"use client"

import * as React from "react"
import { Loader2 } from "lucide-react"

import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { useNav } from "@/components/nav-context"
import type { GiftDialogKind } from "@/components/v2/giving/gift-dialogs"
import { QuickBooksStateLabel } from "@/components/v2/giving/gifts-table"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { fullDate, panelHeading, thankedLine, visibleNote } from "@/lib/giving/format"
import { methodLabel, sourceLabel } from "@/lib/giving/methods"
import { quickBooksState } from "@/lib/giving/quickbooks-state"
import type { GiftRow } from "@/lib/giving/types"

export interface GiftPanelProps {
  /** The selected gift; null closes the panel. */
  gift: GiftRow | null
  timeZone: string
  /** True while a QuickBooks retry for this gift runs. */
  retrying: boolean
  onClose: () => void
  onChange: (kind: GiftDialogKind) => void
  onRetry: (gift: GiftRow) => void
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4 border-t border-border py-3">
      <dt className="w-[116px] shrink-0 pt-2.5 text-ink-2">{label}</dt>
      <dd className="m-0 flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 text-ink">{children}</dd>
    </div>
  )
}

function Value({ muted, children }: { muted?: boolean; children: React.ReactNode }) {
  return <span className={`min-w-0 break-words ${muted ? "text-ink-3" : "text-ink"}`}>{children}</span>
}

/** The selected gift, in a sheet from the right (440px; full width on a phone). */
export function GiftPanel({ gift, timeZone, retrying, onClose, onChange, onRetry }: GiftPanelProps) {
  const { openDonor } = useNav()
  const open = gift !== null
  const note = gift ? visibleNote(gift.memo, gift.notes) : null
  const failed = gift ? quickBooksState(gift) === "failed" : false
  const check = (gift?.checkNumber ?? "").trim()

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" data-testid="gift-panel" className="w-full overflow-y-auto sm:max-w-[440px]">
        <SheetTitle className="px-6 pt-12 text-xl leading-7 font-bold text-ink">{gift ? panelHeading(gift) : "Gift"}</SheetTitle>
        <SheetDescription className="px-6 text-ink-2">
          {gift?.date ? fullDate(gift.date) : "No date on record"}
        </SheetDescription>
        {gift && (
          <div className="flex flex-col gap-6 px-6 pb-6">
            <dl className="m-0 flex flex-col border-b border-border">
              <Row label="How it was given">
                <Value>{methodLabel(gift.method)}</Value>
              </Row>
              <Row label="Fund">
                <Value muted={!gift.fundName}>{gift.fundName ?? "No fund yet"}</Value>
                <button type="button" aria-label="Change fund" onClick={() => onChange("fund")} className={BTN_TEXT}>
                  Change
                </button>
              </Row>
              <Row label="Campaign">
                <Value muted={!gift.campaignName}>{gift.campaignName ?? "No campaign"}</Value>
                <button type="button" aria-label="Change campaign" onClick={() => onChange("campaign")} className={BTN_TEXT}>
                  Change
                </button>
              </Row>
              <Row label="Category">
                <Value muted={!gift.categoryName}>{gift.categoryName ?? "No category"}</Value>
                <button type="button" aria-label="Change category" onClick={() => onChange("category")} className={BTN_TEXT}>
                  Change
                </button>
              </Row>
              {note !== null && (
                <Row label="Note">
                  <span className="min-w-0 break-words whitespace-pre-line">{note}</span>
                </Row>
              )}
              {check !== "" && (
                <Row label="Check number">
                  <Value>{check}</Value>
                </Row>
              )}
              <Row label="Thanked">
                <Value muted={gift.thankedAt === null}>{thankedLine(gift.thankedAt, gift.thankedBy, timeZone)}</Value>
                {gift.thankedAt === null ? (
                  <button type="button" data-testid="panel-thank" onClick={() => onChange("thank")} className={BTN_TEXT}>
                    Mark thanked
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="panel-clear-thanked"
                    aria-label="Clear thanked mark"
                    onClick={() => onChange("clear")}
                    className={BTN_TEXT}
                  >
                    Clear
                  </button>
                )}
              </Row>
              <Row label="QuickBooks">
                <div className="flex min-w-0 flex-col gap-1">
                  <QuickBooksStateLabel row={gift} />
                  {failed && gift.qbError && (
                    <span data-testid="qb-reason" className="break-words text-sm text-ink-2">
                      {gift.qbError}
                    </span>
                  )}
                </div>
                {failed && (
                  <button
                    type="button"
                    data-testid="qb-retry"
                    onClick={() => onRetry(gift)}
                    disabled={retrying}
                    aria-busy={retrying}
                    className={BTN_TEXT}
                  >
                    {retrying ? (
                      <>
                        <Loader2 aria-hidden="true" size={18} strokeWidth={1.5} className="animate-spin motion-reduce:animate-none" />
                        Trying again…
                      </>
                    ) : (
                      "Try again"
                    )}
                  </button>
                )}
              </Row>
              <Row label="Came in through">
                <Value>{sourceLabel(gift.source)}</Value>
              </Row>
            </dl>
            {gift.donorId !== null && (
              <div>
                <button
                  type="button"
                  data-testid="panel-open-profile"
                  onClick={() => {
                    const id = gift.donorId
                    onClose()
                    if (id !== null) openDonor(id)
                  }}
                  className={BTN_SECONDARY}
                >
                  Open profile
                </button>
              </div>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
