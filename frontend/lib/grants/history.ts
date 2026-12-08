/**
 * A grant's history: sent deadlines and payments together, newest first. Pure.
 */

import { longDate, money } from "@/lib/donor-profile/format"

import type { DueItem, HistoryRow, IsoDate, Payment } from "./types"

/** Rows shown before "Show all". */
export const HISTORY_CAP = 5

function cents(n: number): number {
  return Math.round(n * 100)
}

/**
 * "October packet · Sent November 4 · claimed $10,600 · paid November 20 · $10,600", and
 * "Payment received November 20 · $10,000" for a payment linked to nothing.
 * A payment linked to an unsent or missing deadline counts as linked to nothing.
 */
export function historyOf(items: DueItem[], payments: Payment[], today: IsoDate): HistoryRow[] {
  const sentItems = items.filter((i) => i.sentAt !== null && i.sentOn !== null)
  const sentIds = new Set(sentItems.map((i) => i.id))
  const rows: HistoryRow[] = []

  for (const it of sentItems) {
    const sentOn = it.sentOn as IsoDate
    const linked = payments.filter((p) => p.dueItemId === it.id)
    let text = `${it.title} · Sent ${longDate(sentOn, today)}`
    if (it.amountClaimed !== null) text += ` · claimed ${money(it.amountClaimed)}`
    if (linked.length === 1) {
      text += ` · paid ${longDate(linked[0].receivedOn, today)} · ${money(linked[0].amount)}`
    } else if (linked.length > 1) {
      const total = linked.reduce((sum, p) => sum + cents(p.amount), 0) / 100
      const latest = linked.map((p) => p.receivedOn).sort().at(-1) as IsoDate
      text += ` · paid ${money(total)} in ${linked.length} payments, the last on ${longDate(latest, today)}`
    }
    rows.push({ key: `item:${it.id}`, type: "sent", id: it.id, date: sentOn, text, note: null })
  }

  for (const p of payments) {
    if (p.dueItemId !== null && sentIds.has(p.dueItemId)) continue
    rows.push({
      key: `payment:${p.id}`,
      type: "payment",
      id: p.id,
      date: p.receivedOn,
      text: `Payment received ${longDate(p.receivedOn, today)} · ${money(p.amount)}`,
      note: p.note,
    })
  }

  return rows.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1
    if (a.type !== b.type) return a.type === "sent" ? -1 : 1
    return a.text.localeCompare(b.text)
  })
}
