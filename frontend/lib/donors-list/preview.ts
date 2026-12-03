/**
 * Scout's one line in the donors list preview. No model: a sentence filled in
 * from numbers, and it never states a number that is not in the input.
 * Rules: `design-system/vantage/pages/donors.md` → "Scout's words".
 */

import { longDate, money, monthAndYear, withArticle } from "@/lib/donor-profile/format"
import { oneAway } from "@/lib/donor-profile/summary"
import { detectSlipping, readyLine, slippingLine } from "@/lib/home/needs-you"

import { isReadyOrClose } from "./stand"
import type { PreviewLineInput } from "./types"

const NO_GIFT = "No gift on record yet."

export function previewLine(input: PreviewLineInput): string {
  const { donorId, name, today, stand, meter, kinds, recentGifts, lastGift, firstGift, givenThisYear } = input

  if (meter !== null && meter.capacity > 0 && meter.fill >= meter.capacity) {
    return readyLine({
      donorId,
      name,
      fill: meter.fill,
      capacity: meter.capacity,
      lastGiftAmount: lastGift?.amount ?? null,
      lastGiftDate: lastGift?.date ?? null,
    })
  }

  const slipping = detectSlipping({ donorId, name, gifts: [...recentGifts] }, today)
  // Only when the label says so too: the label is decided from the donor record's last-gift
  // date, and a record out of step with its gifts must not get a line that contradicts it.
  if (stand === "slipping" && slipping !== null && slipping.kind === "monthly_stopped") return slippingLine(slipping)

  if (stand === "new" && firstGift !== null) {
    return firstGift.amount === null
      ? `A first gift arrived on ${longDate(firstGift.date, today)}.`
      : `A first gift of ${money(firstGift.amount)} arrived on ${longDate(firstGift.date, today)}.`
  }

  if (stand === "none") {
    const t = input.lastTouchpoint
    return t ? `${NO_GIFT} The last touchpoint was ${withArticle(t.label)} on ${longDate(t.date, today)}.` : NO_GIFT
  }

  if (meter !== null && isReadyOrClose(meter)) {
    const at = `The meter is at ${Math.round(meter.fill)} of ${Math.round(meter.capacity)}.`
    const away = oneAway(kinds, meter.capacity - meter.fill)
    return away ? `One ${away} from ready. ${at}` : `Close to ready. ${at}`
  }

  if (stand === "slipping") {
    if (slipping !== null) return slippingLine(slipping)
    if (lastGift) {
      return `Nothing has arrived since ${monthAndYear(lastGift.date)}. The last gift was ${money(lastGift.amount)}.`
    }
  }

  if (stand === "quiet" && lastGift) {
    return `Gone quiet. The last gift was ${money(lastGift.amount)} in ${monthAndYear(lastGift.date)}.`
  }

  if (givenThisYear > 0) {
    const given = `Has given ${money(givenThisYear)} this year.`
    return lastGift ? `${given} The last gift was ${money(lastGift.amount)} on ${longDate(lastGift.date, today)}.` : given
  }
  return lastGift ? `The last gift was ${money(lastGift.amount)} in ${monthAndYear(lastGift.date)}.` : NO_GIFT
}
