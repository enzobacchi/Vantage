import { describe, expect, it } from "vitest"

import { HISTORY_CAP, historyOf } from "./history"
import type { DueItem, Payment } from "./types"

const TODAY = "2026-12-06"

function item(over: Partial<DueItem>): DueItem {
  return {
    id: "i1", grantId: "g", title: "October packet", fromRepeat: true, periodStart: null, dueOn: "2026-11-05",
    sentAt: "2026-11-04T15:00:00Z", sentOn: "2026-11-04", amountClaimed: null, paymentFollowsAmount: null, ...over,
  }
}
function pay(over: Partial<Payment>): Payment {
  return { id: "p1", grantId: "g", dueItemId: null, amount: 10000, receivedOn: "2026-11-20", note: null, ...over }
}

describe("historyOf", () => {
  it("has a cap of five", () => expect(HISTORY_CAP).toBe(5))

  it("writes a sent row with a claimed amount", () => {
    const [row] = historyOf([item({ amountClaimed: 10600 })], [], TODAY)
    expect(row).toEqual({
      key: "item:i1", type: "sent", id: "i1", date: "2026-11-04",
      text: "October packet · Sent November 4 · claimed $10,600", note: null,
    })
  })
  it("leaves out the claim when none was made", () => {
    expect(historyOf([item({})], [], TODAY)[0].text).toBe("October packet · Sent November 4")
  })
  it("adds one linked payment", () => {
    const rows = historyOf([item({ amountClaimed: 10600 })], [pay({ dueItemId: "i1", amount: 10600 })], TODAY)
    expect(rows).toHaveLength(1)
    expect(rows[0].text).toBe("October packet · Sent November 4 · claimed $10,600 · paid November 20 · $10,600")
  })
  it("sums several linked payments", () => {
    const rows = historyOf(
      [item({})],
      [
        pay({ id: "a", dueItemId: "i1", amount: 5000.5, receivedOn: "2026-11-20" }),
        pay({ id: "b", dueItemId: "i1", amount: 3000, receivedOn: "2026-12-01" }),
      ],
      TODAY
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].text).toBe("October packet · Sent November 4 · paid $8,000.50 in 2 payments, the last on December 1")
  })
  it("writes an unlinked payment with its note", () => {
    const [row] = historyOf([], [pay({ note: "Check 4417" })], TODAY)
    expect(row).toEqual({
      key: "payment:p1", type: "payment", id: "p1", date: "2026-11-20",
      text: "Payment received November 20 · $10,000", note: "Check 4417",
    })
  })
  it("treats a payment linked to an unsent or missing item as unlinked", () => {
    const unsent = item({ id: "u", sentAt: null, sentOn: null })
    const rows = historyOf([unsent], [pay({ id: "a", dueItemId: "u" }), pay({ id: "b", dueItemId: "gone" })], TODAY)
    expect(rows.map((r) => r.key).sort()).toEqual(["payment:a", "payment:b"])
  })
  it("skips a sent item with no sent day", () => {
    expect(historyOf([item({ sentOn: null })], [], TODAY)).toEqual([])
  })
  it("orders newest first, sent before payment on one day, then by text", () => {
    const rows = historyOf(
      [item({ id: "a", title: "A", sentOn: "2026-11-20" }), item({ id: "b", title: "B", sentOn: "2026-10-01" })],
      [pay({ id: "p", receivedOn: "2026-11-20" }), pay({ id: "q", receivedOn: "2026-12-01", amount: 2 }), pay({ id: "r", receivedOn: "2026-12-01", amount: 1 })],
      TODAY
    )
    expect(rows.map((r) => r.key)).toEqual(["payment:r", "payment:q", "item:a", "payment:p", "item:b"])
  })
  it("adds the year to a date in another year", () => {
    expect(historyOf([], [pay({ receivedOn: "2025-11-20" })], TODAY)[0].text).toBe("Payment received November 20, 2025 · $10,000")
  })
})
