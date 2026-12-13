import { describe, expect, it } from "vitest"

import { PAID_LIMITS, TRIAL_LIMITS } from "@/lib/mailings/caps"

import type { StatementPerson } from "./rules"
import {
  becauseLine,
  confirmBody,
  confirmTitle,
  dafLine,
  giftCountWord,
  giftDate,
  money,
  noEmailLine,
  refusalSentence,
  secondCopyBody,
  sendLabel,
  sendTitle,
  STATEMENT_WORDS,
  statementCapSentence,
  statementMonthSentence,
  statementSubject,
  stateWord,
  STATEMENTS_HREF,
  timelineSubject,
  yearLine,
} from "./words"

const person = (patch: Partial<StatementPerson>): StatementPerson => ({
  donorId: "a",
  name: "Ann Able",
  total: 100,
  giftCount: 1,
  dafTotal: 0,
  dafCount: 0,
  state: "ready",
  unsubscribed: false,
  sentAt: null,
  addressGroup: 1,
  ...patch,
})

describe("fixed words", () => {
  it("names the tab and its address", () => {
    expect(STATEMENT_WORDS.tab).toBe("Year-end statements")
    expect(STATEMENTS_HREF).toBe("/dashboard/mailings?tab=statements")
  })
  it("keeps the spec's exact lines", () => {
    expect(STATEMENT_WORDS.noGoods).toBe("No goods or services were provided in exchange for these gifts.")
    expect(STATEMENT_WORDS.missingTaxId).toBe("Your statements won't show a tax ID. Add it in Settings → Organisation.")
    expect(STATEMENT_WORDS.secondCopyTitle).toBe("Send a second copy?")
    expect(STATEMENT_WORDS.unsubscribed).toBe("Unsubscribed from group email")
  })
})

describe("subject and timeline", () => {
  it("builds the subject from the year and the organisation", () => {
    expect(statementSubject(2026, "Sample Outreach")).toBe("Your 2026 giving statement from Sample Outreach")
  })
  it("keeps the subject to one line and a sensible length", () => {
    expect(statementSubject(2026, "Sample\nOutreach")).toBe("Your 2026 giving statement from Sample Outreach")
    expect(statementSubject(2026, "x".repeat(400)).length).toBeLessThanOrEqual(150)
  })
  it("names the timeline entry", () => {
    expect(timelineSubject(2026)).toBe("Year-end statement for 2026")
  })
  it("titles a send", () => {
    expect(sendTitle(2026)).toBe("2026 year-end statements")
  })
})

describe("the year line", () => {
  it("counts givers and addresses", () => {
    expect(yearLine(412, 398, 2026)).toBe("412 people gave in 2026. 398 have an email address.")
    expect(yearLine(1234, 1200, 2026)).toBe("1,234 people gave in 2026. 1,200 have an email address.")
  })
  it("reads right for one and for none", () => {
    expect(yearLine(1, 1, 2026)).toBe("1 person gave in 2026. 1 has an email address.")
    expect(yearLine(3, 0, 2026)).toBe("3 people gave in 2026. None has an email address.")
    expect(yearLine(0, 0, 2026)).toBe("Nobody gave in 2026.")
  })
  it("says printing comes later for people without an address", () => {
    expect(noEmailLine(14)).toBe("14 people have no email address. Printing statements comes later.")
    expect(noEmailLine(1)).toBe("1 person has no email address. Printing statements comes later.")
    expect(noEmailLine(0)).toBeNull()
  })
})

describe("a row's words", () => {
  const today = "2027-01-20T12:00:00Z"
  it("says each state", () => {
    expect(stateWord(person({}), today, "UTC")).toBe("Ready")
    expect(stateWord(person({ state: "no_email" }), today, "UTC")).toBe("No email address")
    expect(stateWord(person({ state: "sent", sentAt: "2027-01-12T10:00:00Z" }), today, "UTC")).toBe("Sent January 12")
    expect(stateWord(person({ state: "sent", sentAt: "2026-02-03T10:00:00Z" }), today, "UTC")).toBe("Sent February 3, 2026")
    expect(stateWord(person({ state: "sent", sentAt: null }), today, "UTC")).toBe("Sent")
    expect(stateWord(person({ state: "unconfirmed" }), today, "UTC")).toBe("Not confirmed")
    expect(stateWord(person({ state: "held" }), today, "UTC")).toBe("Can't be emailed")
  })
  it("counts gifts", () => {
    expect(giftCountWord(1)).toBe("1 gift")
    expect(giftCountWord(12)).toBe("12 gifts")
    expect(giftCountWord(0)).toBe("No gifts")
  })
  it("notes donor-advised fund gifts apart", () => {
    expect(dafLine(2500, 1)).toBe("+ $2,500.00 through a donor-advised fund")
    expect(dafLine(0, 0)).toBeNull()
  })
})

describe("money and dates", () => {
  it("writes dollars and cents", () => {
    expect(money(100)).toBe("$100.00")
    expect(money(1234.5)).toBe("$1,234.50")
    expect(money(0)).toBe("$0.00")
    expect(money(-10)).toBe("-$10.00")
    expect(money(166.5)).toBe("$166.50")
  })
  it("writes a gift's day without shifting it", () => {
    expect(giftDate("2026-01-01")).toBe("Jan 1, 2026")
    expect(giftDate("2026-12-31")).toBe("Dec 31, 2026")
    expect(giftDate("2026-13-40")).toBe("2026-13-40")
    expect(giftDate("soon")).toBe("soon")
  })
})

describe("sending", () => {
  it("labels the button", () => {
    expect(sendLabel(398)).toBe("Send 398 statements")
    expect(sendLabel(1)).toBe("Send 1 statement")
    expect(sendLabel(0)).toBe("Send statements")
    expect(sendLabel(1200)).toBe("Send 1,200 statements")
  })
  it("asks before sending", () => {
    expect(confirmTitle(398)).toBe("Send 398 statements?")
    expect(confirmTitle(1)).toBe("Send 1 statement?")
    expect(confirmBody({ year: 2026, fromName: "Sample Outreach", people: 398, emails: 398, secondCopies: 0 })).toBe(
      "Each person gets their own 2026 giving statement from Sample Outreach. People who unsubscribed from group email get theirs too.",
    )
  })
  it("says when people share an address, and when second copies go", () => {
    expect(confirmBody({ year: 2026, fromName: "Sample Outreach", people: 398, emails: 396, secondCopies: 0 })).toContain(
      "People who share an address get one email between them (396 emails in all).",
    )
    expect(confirmBody({ year: 2026, fromName: "Sample Outreach", people: 3, emails: 3, secondCopies: 2 })).toContain(
      "2 of them are second copies.",
    )
    expect(confirmBody({ year: 2026, fromName: "Sample Outreach", people: 1, emails: 1, secondCopies: 1 })).toContain("It is a second copy.")
  })
  it("asks before a second copy", () => {
    expect(secondCopyBody(person({ state: "sent", sentAt: "2027-01-12T10:00:00Z" }), 2026, "2027-01-20T12:00:00Z", "UTC")).toBe(
      "Ann Able was sent their 2026 statement on January 12.",
    )
    expect(secondCopyBody(person({ state: "unconfirmed" }), 2026, "2027-01-20T12:00:00Z", "UTC")).toBe(
      "A 2026 statement for Ann Able may already have arrived. We couldn't confirm it.",
    )
  })
})

describe("the email's own lines", () => {
  it("says why they are getting it", () => {
    expect(becauseLine("Sample Outreach", 2026)).toBe(
      "You're receiving this because you gave to Sample Outreach in 2026. It's a record for your taxes, so it is sent even if you've unsubscribed from group email.",
    )
  })
})

describe("limits", () => {
  it("says nothing when it fits", () => {
    expect(statementCapSentence(50, TRIAL_LIMITS)).toBeNull()
    expect(statementMonthSentence(0, 100, TRIAL_LIMITS)).toBeNull()
    expect(statementCapSentence(5000, PAID_LIMITS)).toBeNull()
  })
  it("explains the per-send limit", () => {
    expect(statementCapSentence(51, TRIAL_LIMITS)).toBe(
      "On the free trial, statements can go to 50 addresses at a time. You've ticked 51. Choose a plan to lift the limit.",
    )
    expect(statementCapSentence(5200, PAID_LIMITS)).toBe(
      "Statements can go to 5,000 addresses at a time. You've ticked 5,200. Send them in two goes.",
    )
  })
  it("explains the monthly limit", () => {
    expect(statementMonthSentence(100, 5, TRIAL_LIMITS)).toBe(
      "Your free trial has used all 100 emails for this month. Choose a plan to lift the limit.",
    )
    expect(statementMonthSentence(90, 20, TRIAL_LIMITS)).toBe(
      "Your free trial has 10 of 100 emails left this month, and these statements need 20. Choose a plan to lift the limit.",
    )
    expect(statementMonthSentence(14900, 398, PAID_LIMITS)).toBe(
      "Your organisation has sent 14,900 of 15,000 emails this month, so only 100 more can go until next month. These statements need 398.",
    )
  })
})

describe("refusals", () => {
  it("has a sentence for every reason, and none is empty", () => {
    const reasons = [
      "forbidden",
      "invalid",
      "no_sender",
      "not_set_up",
      "count_changed",
      "empty",
      "running",
      "already_sent",
      "changed",
      "rate_limited",
      "send_failed",
      "not_found",
      "error",
    ] as const
    for (const r of reasons) expect(refusalSentence(r, 2026).length).toBeGreaterThan(10)
  })
  it("names the year where it helps", () => {
    expect(refusalSentence("running", 2026)).toBe("A send of 2026 statements is still going. Let it finish, or stop it, before starting another.")
    expect(refusalSentence("already_sent", 2026)).toBe(
      "Someone you ticked has been sent their 2026 statement since this page loaded. Nothing was sent. The list is up to date now.",
    )
  })
})
