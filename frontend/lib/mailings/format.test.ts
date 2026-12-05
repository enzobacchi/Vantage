import { describe, expect, it } from "vitest"

import { listStatus, mailingDate, people, progressLine, recipientStatusWord, resultLine, sentLine } from "./format"
import type { MailingSummary, RecipientCounts, RecipientStatus } from "./types"
import { ZERO_COUNTS } from "./types"

const counts = (patch: Partial<RecipientCounts>): RecipientCounts => ({ ...ZERO_COUNTS, ...patch })

describe("people", () => {
  it("words the count", () => {
    expect(people(1)).toBe("1 person")
    expect(people(0)).toBe("0 people")
    expect(people(412)).toBe("412 people")
    expect(people(3012)).toBe("3,012 people")
  })
})

describe("mailingDate", () => {
  const today = "2026-12-04T12:00:00Z"
  it("leaves the year off in the current year", () => {
    expect(mailingDate("2026-12-04T09:00:00Z", today, "UTC")).toBe("December 4")
  })
  it("adds the year otherwise", () => {
    expect(mailingDate("2025-12-04T09:00:00Z", today, "UTC")).toBe("December 4, 2025")
  })
  it("reads the day in the given time zone", () => {
    expect(mailingDate("2026-12-05T02:00:00Z", today, "America/New_York")).toBe("December 4")
    expect(mailingDate("2026-12-05T02:00:00Z", today, "UTC")).toBe("December 5")
  })
  it("compares the year in that zone", () => {
    expect(mailingDate("2026-01-01T02:00:00Z", "2026-06-01T00:00:00Z", "America/New_York")).toBe("December 31, 2025")
  })
  it("falls back to UTC for a bad zone and to empty for a bad date", () => {
    expect(mailingDate("2026-12-04T09:00:00Z", today, "Not/AZone")).toBe("December 4")
    expect(mailingDate("garbage", today, "UTC")).toBe("")
  })
})

describe("progressLine", () => {
  it("counts everything no longer waiting while sending", () => {
    expect(progressLine(counts({ total: 412, sent: 100, failed: 15, unconfirmed: 5, queued: 292 }), "sending")).toBe("Sending. 120 of 412.")
  })
  it("counts what went when paused", () => {
    expect(progressLine(counts({ total: 3000, sent: 1200, queued: 1800 }), "paused")).toBe("Paused. 1,200 of 3,000 sent.")
  })
})

describe("listStatus", () => {
  const summary = (status: MailingSummary["status"], c: RecipientCounts): MailingSummary => ({
    id: "1",
    subject: "s",
    status,
    audienceLabel: "",
    counts: c,
    updatedAt: "2026-12-04T00:00:00Z",
    queuedAt: null,
    finishedAt: null,
    sentByName: null,
  })
  it("words each state", () => {
    expect(listStatus(summary("sending", counts({ total: 3000, sent: 1200 })))).toBe("Paused, 1,200 of 3,000 sent")
    expect(listStatus(summary("stopped", counts({ total: 412, sent: 120 })))).toBe("Stopped after 120 of 412")
    expect(listStatus(summary("sent", counts({ total: 412, sent: 412 })))).toBe("412 people")
    expect(listStatus(summary("sent", counts({ total: 1, sent: 1 })))).toBe("1 person")
    expect(listStatus(summary("draft", ZERO_COUNTS))).toBe("")
  })
})

describe("sentLine", () => {
  const args = { counts: counts({ total: 412, sent: 412 }), finishedAt: "2026-12-04T15:00:00Z", sentByName: "Dana", todayIso: "2026-12-04T20:00:00Z", timeZone: "UTC" }
  it("says when and by whom", () => {
    expect(sentLine(args)).toBe("Sent to 412 people on December 4 by Dana.")
  })
  it("leaves out what it does not know", () => {
    expect(sentLine({ ...args, sentByName: null })).toBe("Sent to 412 people on December 4.")
    expect(sentLine({ ...args, finishedAt: null })).toBe("Sent to 412 people by Dana.")
    expect(sentLine({ ...args, finishedAt: null, sentByName: null })).toBe("Sent to 412 people.")
  })
})

describe("resultLine", () => {
  it("says what went", () => {
    expect(resultLine(counts({ total: 412, sent: 412 }))).toBe("Sent to 412 people.")
    expect(resultLine(counts({ total: 412, sent: 409, failed: 2, unconfirmed: 1 }))).toBe("Sent to 409 people. 3 could not be sent.")
    expect(resultLine(counts({ total: 2, sent: 1, failed: 1 }))).toBe("Sent to 1 person. 1 could not be sent.")
  })
})

describe("recipientStatusWord", () => {
  it("has a word for every status", () => {
    const expected: Record<RecipientStatus, string> = {
      queued: "Waiting",
      sending: "Sending",
      sent: "Sent",
      failed: "Failed",
      unconfirmed: "Not confirmed",
      cancelled: "Left out when stopped",
      delivered: "Sent",
      bounced: "Bounced",
      complained: "Marked as spam",
    }
    for (const [status, word] of Object.entries(expected)) expect(recipientStatusWord(status as RecipientStatus)).toBe(word)
  })
})
