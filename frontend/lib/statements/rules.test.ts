import { describe, expect, it } from "vitest"

import {
  addressLines,
  buildRecipients,
  canTick,
  cleanNote,
  isStatementYear,
  needsSecondCopy,
  parseStatement,
  personState,
  selectionOf,
  STATEMENT_NOTE_MAX,
  statementQueueOutcome,
  statementYears,
  yearCounts,
  type StatementPerson,
} from "./rules"

const person = (patch: Partial<StatementPerson> & { donorId: string }): StatementPerson => ({
  name: "Ann Able",
  total: 100,
  giftCount: 1,
  dafTotal: 0,
  dafCount: 0,
  state: "ready",
  unsubscribed: false,
  sentAt: null,
  addressGroup: null,
  ...patch,
})

describe("which years", () => {
  it("offers last calendar year first, five in all", () => {
    expect(statementYears("2027-01-15")).toEqual([2026, 2025, 2024, 2023, 2022])
    expect(statementYears("2026-12-31")).toEqual([2025, 2024, 2023, 2022, 2021])
  })
  it("never offers the year still running", () => {
    expect(statementYears("2027-01-01")).not.toContain(2027)
  })
  it("falls back to nothing for a day it cannot read", () => {
    expect(statementYears("soon")).toEqual([])
  })
  it("accepts only a year on offer", () => {
    expect(isStatementYear(2026, "2027-01-15")).toBe(true)
    expect(isStatementYear(2022, "2027-01-15")).toBe(true)
    expect(isStatementYear(2021, "2027-01-15")).toBe(false)
    expect(isStatementYear(2027, "2027-01-15")).toBe(false)
    expect(isStatementYear("2026", "2027-01-15")).toBe(false)
    expect(isStatementYear(2026.5, "2027-01-15")).toBe(false)
    expect(isStatementYear(null, "2027-01-15")).toBe(false)
  })
})

describe("the note", () => {
  it("is optional", () => {
    expect(cleanNote(undefined)).toEqual({ ok: true, note: null })
    expect(cleanNote("   \n ")).toEqual({ ok: true, note: null })
  })
  it("is trimmed and keeps its line breaks", () => {
    expect(cleanNote("  Thank you.\r\nSee you soon.  ")).toEqual({ ok: true, note: "Thank you.\nSee you soon." })
  })
  it("stops at 600 characters", () => {
    expect(cleanNote("a".repeat(STATEMENT_NOTE_MAX)).ok).toBe(true)
    expect(cleanNote("a".repeat(STATEMENT_NOTE_MAX + 1)).ok).toBe(false)
  })
  it("refuses anything that is not text", () => {
    expect(cleanNote(12).ok).toBe(false)
    expect(cleanNote({}).ok).toBe(false)
  })
})

describe("a person's state", () => {
  const base = { hasEmail: true, optOut: null, sentAt: null, unconfirmed: false }
  it("is ready with an address and nothing sent", () => {
    expect(personState(base)).toBe("ready")
  })
  it("is ready when they only unsubscribed from group email", () => {
    expect(personState({ ...base, optOut: "unsubscribed" })).toBe("ready")
    expect(personState({ ...base, optOut: "manual" })).toBe("ready")
  })
  it("is held back when the address bounced or complained", () => {
    expect(personState({ ...base, optOut: "bounced" })).toBe("held")
    expect(personState({ ...base, optOut: "complained" })).toBe("held")
  })
  it("has no email first of all", () => {
    expect(personState({ ...base, hasEmail: false, sentAt: "2027-01-12T10:00:00Z", optOut: "bounced" })).toBe("no_email")
  })
  it("is sent once one went, even if a later one was not confirmed", () => {
    expect(personState({ ...base, sentAt: "2027-01-12T10:00:00Z" })).toBe("sent")
    expect(personState({ ...base, sentAt: "2027-01-12T10:00:00Z", unconfirmed: true })).toBe("sent")
  })
  it("is not confirmed when one may have gone", () => {
    expect(personState({ ...base, unconfirmed: true })).toBe("unconfirmed")
  })
  it("a held address outranks a sent statement (the bounce came after)", () => {
    expect(personState({ ...base, sentAt: "2027-01-12T10:00:00Z", optOut: "bounced" })).toBe("held")
  })
  it("says who can be ticked and who needs asking first", () => {
    expect((["ready", "sent", "unconfirmed", "no_email", "held"] as const).map(canTick)).toEqual([true, true, true, false, false])
    expect((["ready", "sent", "unconfirmed", "no_email", "held"] as const).map(needsSecondCopy)).toEqual([false, true, true, false, false])
  })
})

describe("counts", () => {
  const people = [
    person({ donorId: "a", addressGroup: 1 }),
    person({ donorId: "b", addressGroup: 1 }),
    person({ donorId: "c", state: "no_email" }),
    person({ donorId: "d", state: "sent", sentAt: "2027-01-12T10:00:00Z", addressGroup: 2 }),
    person({ donorId: "e", state: "held", addressGroup: 3 }),
    person({ donorId: "f", state: "unconfirmed", addressGroup: 4 }),
  ]
  it("counts the year", () => {
    expect(yearCounts(people)).toEqual({ gave: 6, withEmail: 5, noEmail: 1, ready: 2 })
  })
  it("counts a selection: people, emails (a shared address once) and second copies", () => {
    expect(selectionOf(people, new Set(["a", "b", "d", "f"]))).toEqual({ people: 4, emails: 3, secondCopies: ["d", "f"] })
  })
  it("ignores a tick on someone who cannot be sent to, or who is not on the list", () => {
    expect(selectionOf(people, new Set(["c", "e", "zz"]))).toEqual({ people: 0, emails: 0, secondCopies: [] })
  })
  it("counts a person without a group as their own email", () => {
    expect(selectionOf([person({ donorId: "x" }), person({ donorId: "y" })], new Set(["x", "y"]))).toEqual({
      people: 2,
      emails: 2,
      secondCopies: [],
    })
  })
})

describe("one email per address", () => {
  it("puts people who share an address in one email, by name", () => {
    const out = buildRecipients([
      { donorId: "2", name: "Bob Able", firstName: "Bob", email: "Home@x.test" },
      { donorId: "3", name: "Cara Daf", firstName: "Cara", email: " cara@x.test " },
      { donorId: "1", name: "Ann Able", firstName: "Ann", email: "home@x.test" },
    ])
    expect(out).toEqual([
      { email: "home@x.test", key: "home@x.test", name: "Ann Able and Bob Able", firstName: null, donorIds: ["1", "2"] },
      { email: "cara@x.test", key: "cara@x.test", name: "Cara Daf", firstName: "Cara", donorIds: ["3"] },
    ])
  })
  it("leaves out an address it cannot use, and a person listed twice", () => {
    const out = buildRecipients([
      { donorId: "1", name: "Ann", firstName: null, email: "not an address" },
      { donorId: "2", name: "Bob", firstName: null, email: null },
      { donorId: "3", name: "Cara", firstName: null, email: "cara@x.test" },
      { donorId: "3", name: "Cara", firstName: null, email: "cara@x.test" },
    ])
    expect(out.map((r) => r.donorIds)).toEqual([["3"]])
  })
})

describe("the database's answer when a send starts", () => {
  it("reads every code", () => {
    expect(statementQueueOutcome(398)).toEqual({ kind: "queued", total: 398 })
    expect(statementQueueOutcome(0)).toEqual({ kind: "empty" })
    expect(statementQueueOutcome(-3)).toEqual({ kind: "over_month" })
    expect(statementQueueOutcome(-4)).toEqual({ kind: "over_cap" })
    expect(statementQueueOutcome(-5)).toEqual({ kind: "running" })
    expect(statementQueueOutcome(-6)).toEqual({ kind: "already_sent" })
    expect(statementQueueOutcome(-7)).toEqual({ kind: "changed" })
  })
  it("treats anything else as unknown, never as queued", () => {
    expect(statementQueueOutcome(-1)).toEqual({ kind: "unknown" })
    expect(statementQueueOutcome(-2)).toEqual({ kind: "unknown" })
    expect(statementQueueOutcome(1.5)).toEqual({ kind: "unknown" })
    expect(statementQueueOutcome(Number.NaN)).toEqual({ kind: "unknown" })
  })
})

describe("the frozen statement", () => {
  const section = {
    donorId: "ee22d000-0000-0000-0000-000000000001",
    name: "Ann Able",
    address: { street: "1 Elm St", city: "Fargo", state: "ND", zip: "58102" },
    gifts: [{ date: "2026-01-01", amount: 100, fund: "Building" }],
    total: 100,
    dafGifts: [{ date: "2026-05-05", amount: 500, fund: null }],
    dafTotal: 500,
  }
  it("reads what the database froze", () => {
    expect(parseStatement({ sections: [section] })).toEqual({ sections: [section] })
  })
  it("reads an address with parts missing", () => {
    const s = parseStatement({ sections: [{ ...section, address: { street: null, city: null, state: null, zip: null } }] })
    expect(s?.sections[0].address).toEqual({ street: null, city: null, state: null, zip: null })
  })
  it("reads amounts the database sent as text", () => {
    const s = parseStatement({ sections: [{ ...section, total: "100.50", gifts: [{ date: "2026-01-01", amount: "100.50", fund: null }] }] })
    expect(s?.sections[0].total).toBe(100.5)
    expect(s?.sections[0].gifts[0].amount).toBe(100.5)
  })
  it("refuses anything it cannot state exactly", () => {
    expect(parseStatement(null)).toBeNull()
    expect(parseStatement({})).toBeNull()
    expect(parseStatement({ sections: [] })).toBeNull()
    expect(parseStatement({ sections: [{ ...section, total: "a lot" }] })).toBeNull()
    expect(parseStatement({ sections: [{ ...section, gifts: [{ date: "January", amount: 1, fund: null }] }] })).toBeNull()
    expect(parseStatement({ sections: [{ ...section, gifts: "none" }] })).toBeNull()
    expect(parseStatement({ sections: [{ ...section, name: 7 }] })).toBeNull()
    expect(parseStatement({ sections: [{ ...section, gifts: [], dafGifts: [] }] })).toBeNull()
  })
})

describe("address lines", () => {
  it("lays out street, then town, state and zip", () => {
    expect(addressLines({ street: "1 Elm St\nApt 2", city: "Fargo", state: "ND", zip: "58102" })).toEqual(["1 Elm St", "Apt 2", "Fargo, ND 58102"])
  })
  it("uses what there is", () => {
    expect(addressLines({ street: null, city: "Fargo", state: null, zip: null })).toEqual(["Fargo"])
    expect(addressLines({ street: " ", city: null, state: "ND", zip: "58102" })).toEqual(["ND 58102"])
    expect(addressLines({ street: null, city: null, state: null, zip: null })).toEqual([])
  })
})
