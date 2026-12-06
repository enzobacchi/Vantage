import { describe, expect, it } from "vitest"

import { groupEmailLine, pictureSummary, quickBooksActivity, scoutSummary } from "./scout"
import type { Arrivals, Picture, QuickBooksState } from "./types"

const NOW = new Date("2026-12-05T15:00:00Z")
const TZ = "UTC"
const on: QuickBooksState = { kind: "on" }
const off: QuickBooksState = { kind: "off" }

function arr(over: Partial<Record<"quickbooks" | "manual" | "voice" | "csv_import", { count: number; lastAddedAt: string | null }>> = {}, windowTotal = 0): Arrivals {
  const none = { count: 0, lastAddedAt: null }
  return { windowTotal, allTimeTotal: windowTotal, bySource: { quickbooks: none, manual: none, voice: none, csv_import: none, ...over } }
}
const s = (qb: QuickBooksState, arrivals: Arrivals | null) => scoutSummary({ qb, arrivals, now: NOW, timeZone: TZ })

describe("scoutSummary", () => {
  it("reconnect with a known last arrival", () => {
    expect(s({ kind: "reconnect", reason: "x" }, arr({ quickbooks: { count: 0, lastAddedAt: "2026-11-28T10:00:00Z" } }))).toBe(
      "QuickBooks needs reconnecting. Nothing has arrived from it since November 28."
    )
  })
  it("reconnect without one", () => {
    expect(s({ kind: "reconnect", reason: null }, arr())).toBe("QuickBooks needs reconnecting.")
  })
  it("reconnect with counts unknown", () => {
    expect(s({ kind: "reconnect", reason: null }, null)).toBe("QuickBooks needs reconnecting.")
  })
  it("stale", () => {
    const text = "QuickBooks has not been checked for 3 days. Press Manage, then Check for new gifts now."
    expect(s({ kind: "stale", days: 3 }, arr({ quickbooks: { count: 5, lastAddedAt: null } }, 5))).toBe(text)
    expect(s({ kind: "stale", days: 3 }, null)).toBe(text)
  })
  it("flowing, nobody typed one in", () => {
    expect(s(on, arr({ quickbooks: { count: 12, lastAddedAt: "2026-12-04T00:00:00Z" } }, 12))).toBe(
      "Everything is flowing. 12 gifts arrived from QuickBooks in the last 7 days, and nobody typed one in."
    )
  })
  it("singular and comma", () => {
    expect(s(on, arr({ quickbooks: { count: 1, lastAddedAt: null } }, 1))).toBe(
      "Everything is flowing. 1 gift arrived from QuickBooks in the last 7 days, and nobody typed one in."
    )
    expect(s(on, arr({ quickbooks: { count: 1000, lastAddedAt: null } }, 1000))).toContain("1,000 gifts arrived")
  })
  it("flowing, some typed in (by hand)", () => {
    expect(s(on, arr({ quickbooks: { count: 12, lastAddedAt: null }, manual: { count: 1, lastAddedAt: null } }, 13))).toBe(
      "Everything is flowing. 12 gifts arrived from QuickBooks in the last 7 days."
    )
  })
  it("a voice gift counts as typed in", () => {
    expect(s(on, arr({ quickbooks: { count: 12, lastAddedAt: null }, voice: { count: 1, lastAddedAt: null } }, 13))).toBe(
      "Everything is flowing. 12 gifts arrived from QuickBooks in the last 7 days."
    )
  })
  it("a spreadsheet gift is not typed in", () => {
    expect(s(on, arr({ quickbooks: { count: 12, lastAddedAt: null }, csv_import: { count: 4, lastAddedAt: null } }, 16))).toContain("and nobody typed one in.")
  })
  it("on, nothing arrived", () => {
    expect(s(on, arr())).toBe("QuickBooks is on. Nothing new has arrived from it in the last 7 days.")
    expect(s(on, arr({ manual: { count: 3, lastAddedAt: null } }, 3))).toBe("QuickBooks is on. Nothing new has arrived from it in the last 7 days.")
  })
  it("on, counts unknown", () => {
    expect(s(on, null)).toBe("QuickBooks is on.")
  })
  it("off, gifts added", () => {
    expect(s(off, arr({ manual: { count: 4, lastAddedAt: null }, csv_import: { count: 2, lastAddedAt: null } }, 6))).toBe(
      "Nothing is plugged in yet. 6 gifts were added by hand or from a spreadsheet in the last 7 days."
    )
    expect(s(off, arr({ manual: { count: 1, lastAddedAt: null } }, 1))).toBe(
      "Nothing is plugged in yet. 1 gift was added by hand or from a spreadsheet in the last 7 days."
    )
  })
  it("off, counts only gifts added by hand or from a spreadsheet", () => {
    expect(s(off, arr({ quickbooks: { count: 5, lastAddedAt: null }, voice: { count: 2, lastAddedAt: null } }, 9))).toBe(
      "Nothing is plugged in yet. 2 gifts were added by hand or from a spreadsheet in the last 7 days."
    )
    expect(s(off, arr({ quickbooks: { count: 5, lastAddedAt: null } }, 5))).toBe(
      "Nothing is plugged in yet. Gifts reach Vantage when someone enters them or brings in a spreadsheet."
    )
  })
  it("off, nothing added", () => {
    expect(s(off, arr())).toBe("Nothing is plugged in yet. Gifts reach Vantage when someone enters them or brings in a spreadsheet.")
  })
  it("off, counts unknown", () => {
    expect(s(off, null)).toBe("Nothing is plugged in yet.")
  })
})

describe("quickBooksActivity", () => {
  const base = { now: NOW, timeZone: TZ }
  it("joins checked and last gift", () => {
    expect(
      quickBooksActivity({ ...base, state: on, lastSyncedAt: "2026-12-05T14:52:00Z", lastGiftAt: "2026-12-02T09:00:00Z" })
    ).toBe("Checked 8 minutes ago · Last gift arrived December 2")
  })
  it("either part alone", () => {
    expect(quickBooksActivity({ ...base, state: on, lastSyncedAt: "2026-12-05T14:52:00Z", lastGiftAt: null })).toBe("Checked 8 minutes ago")
    expect(quickBooksActivity({ ...base, state: on, lastSyncedAt: null, lastGiftAt: "2026-12-02T09:00:00Z" })).toBe("Last gift arrived December 2")
  })
  it("nothing known, or not connected", () => {
    expect(quickBooksActivity({ ...base, state: on, lastSyncedAt: null, lastGiftAt: null })).toBeNull()
    expect(quickBooksActivity({ ...base, state: off, lastSyncedAt: null, lastGiftAt: "2026-12-02T09:00:00Z" })).toBeNull()
  })
  it("needing reconnecting shows only the last gift", () => {
    expect(
      quickBooksActivity({ ...base, state: { kind: "reconnect", reason: null }, lastSyncedAt: "2026-12-05T14:52:00Z", lastGiftAt: "2026-11-28T09:00:00Z" })
    ).toBe("Last gift arrived November 28")
  })
})

describe("groupEmailLine", () => {
  it("platform address", () => {
    expect(groupEmailLine({ kind: "set_up", from: { kind: "platform", address: "salt-outreach@mail.vantagedonorai.com" } })).toBe(
      "From salt-outreach@mail.vantagedonorai.com. Replies go to the person who sends."
    )
  })
  it("own domain", () => {
    expect(groupEmailLine({ kind: "set_up", from: { kind: "own", domain: "saltoutreach.org" } })).toBe("From people's own @saltoutreach.org addresses.")
  })
  it("not set up", () => {
    expect(groupEmailLine({ kind: "not_set_up" })).toBe("Fill in the sending details in Mailings to start.")
  })
})

describe("pictureSummary", () => {
  const run = (p: Picture) => pictureSummary(p, NOW, TZ)
  it("empty", () => {
    expect(run({ empty: true, lanes: [{ kind: "quickbooks", state: off, lastSyncedAt: null, count: 0 }] })).toBe(
      "QuickBooks is not connected. Gifts would arrive on their own. No gifts in Vantage yet."
    )
  })
  it("connected with counts", () => {
    expect(run({ empty: false, lanes: [{ kind: "quickbooks", state: on, lastSyncedAt: "2026-12-05T14:52:00Z", count: 12 }] })).toBe(
      "QuickBooks is on, checked 8 minutes ago. 12 gifts arrived in the last 7 days."
    )
  })
  it("stale, reconnect and unknown counts", () => {
    expect(run({ empty: false, lanes: [{ kind: "quickbooks", state: { kind: "stale", days: 3 }, lastSyncedAt: null, count: null }] })).toBe(
      "QuickBooks is on, but has not been checked for 3 days."
    )
    expect(run({ empty: false, lanes: [{ kind: "quickbooks", state: { kind: "reconnect", reason: null }, lastSyncedAt: null, count: 0 }] })).toBe(
      "QuickBooks needs reconnecting. 0 gifts arrived in the last 7 days."
    )
  })
  it("other lanes", () => {
    const text = run({
      empty: false,
      lanes: [
        { kind: "quickbooks", state: off, lastSyncedAt: null, count: 0 },
        { kind: "hand", count: 2, lastAddedAt: "2026-11-12T10:00:00Z" },
        { kind: "spreadsheet", count: 0, lastAddedAt: "2026-11-12T10:00:00Z" },
        { kind: "other", count: 3 },
      ],
    })
    expect(text).toBe(
      "QuickBooks is not connected. Gifts would arrive on their own. Entered by hand: 2 in the last 7 days. From a spreadsheet: last one on November 12. Other: 3 in the last 7 days."
    )
  })
})
