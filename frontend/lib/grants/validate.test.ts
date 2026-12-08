import { describe, expect, it } from "vitest"

import {
  MAX_AMOUNT, MESSAGES, grantInputSchema, isIsoDate, parseAmount, parseGrantForm, parsePaymentForm, parseSentForm,
  paymentInputSchema, paymentInputSchemaFor, sentInputSchema, sentInputSchemaFor, type GrantForm,
} from "./validate"

const TODAY = "2026-12-06"
const UUID = "3f2c1b9e-8a4d-4c6e-9b1a-2d7e5f0a8c11"
const UUID2 = "9b1e7a52-6c3d-4f08-8e2a-5d4c7b9a1e30"

describe("parseAmount", () => {
  it.each([
    ["120000", 120000],
    ["120,000", 120000],
    ["$120,000.50", 120000.5],
    [" $5 ", 5],
    ["0", 0],
    ["12.5", 12.5],
    ["$ 7", 7],
  ])("accepts %s", (text, n) => expect(parseAmount(text)).toBe(n))

  it.each(["", "   ", "-5", "$-5", "1.234", "12abc", "abc", "1,2", "12,34,567", "$", ".5", "1e5", "5.", "1 000"])(
    "refuses %j",
    (text) => expect(parseAmount(text)).toBeNull()
  )
})

describe("isIsoDate", () => {
  it("accepts real days", () => {
    expect(isIsoDate("2027-02-28")).toBe(true)
    expect(isIsoDate("2028-02-29")).toBe(true)
  })
  it("rejects impossible and badly written days", () => {
    for (const s of ["2027-02-30", "2027-02-29", "2027-13-01", "2027-00-10", "2027-2-3", "27-02-03", "", "2027-02-03T00:00"]) {
      expect(isIsoDate(s), s).toBe(false)
    }
  })
})

describe("MESSAGES", () => {
  it("carries the spec's wording", () => {
    expect(MESSAGES.funderName).toBe("Give the funder a name.")
    expect(MESSAGES.amountLarge).toBe("That amount is too large.")
    expect(MESSAGES.tooManyRepeats).toBe("That makes too many deadlines. Keep a repeating rule under ten years.")
    expect(MESSAGES.tooManyOneOffs).toBe("Add at most 20 one-off deadlines.")
    expect(MESSAGES.undoGone).toBe("Undo is no longer available.")
  })
})

function form(over: Partial<GrantForm> = {}): GrantForm {
  return {
    funderName: " Lakeshore County ",
    donorId: "",
    purpose: "",
    kind: "reimbursement",
    awardedAmount: "$120,000",
    startsOn: "2027-01-01",
    endsOn: "2027-12-31",
    repeatCadence: "",
    repeatDay: "5",
    repeatLabel: "Reimbursement packet",
    note: "",
    oneOffs: [],
    ...over,
  }
}
function errorsOf(f: GrantForm) {
  const r = parseGrantForm(f, TODAY)
  if (r.ok) throw new Error("expected errors")
  return r.errors
}

describe("parseGrantForm", () => {
  it("parses a plain grant", () => {
    const r = parseGrantForm(form(), TODAY)
    expect(r).toEqual({
      ok: true,
      value: {
        funderName: "Lakeshore County", donorId: null, purpose: null, kind: "reimbursement", awardedAmount: 120000,
        startsOn: "2027-01-01", endsOn: "2027-12-31", repeat: null, note: null, oneOffs: [],
      },
    })
  })
  it("parses a repeating rule, a link and one-offs", () => {
    const r = parseGrantForm(
      form({
        donorId: UUID, purpose: " Food program ", repeatCadence: "monthly", note: " hi ",
        oneOffs: [{ id: UUID2, title: " Final report ", dueOn: "2028-02-01", paymentFollowsAmount: "10,000" }, { title: "Audit", dueOn: "2028-03-01", paymentFollowsAmount: "" }],
      }),
      TODAY
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.repeat).toEqual({ cadence: "monthly", day: 5, label: "Reimbursement packet" })
    expect(r.value.donorId).toBe(UUID)
    expect(r.value.purpose).toBe("Food program")
    expect(r.value.note).toBe("hi")
    expect(r.value.oneOffs).toEqual([
      { id: UUID2, title: "Final report", dueOn: "2028-02-01", paymentFollowsAmount: 10000 },
      { title: "Audit", dueOn: "2028-03-01", paymentFollowsAmount: null },
    ])
  })
  it("accepts an open-ended award with no end", () => {
    expect(parseGrantForm(form({ kind: "award", endsOn: "" }), TODAY).ok).toBe(true)
  })

  it("refuses an empty or long funder name", () => {
    expect(errorsOf(form({ funderName: "  " })).funderName).toBe(MESSAGES.funderName)
    expect(errorsOf(form({ funderName: "x".repeat(121) })).funderName).toBe(MESSAGES.funderLong)
  })
  it("refuses negative, zero, bad and huge amounts", () => {
    expect(errorsOf(form({ awardedAmount: "-5" })).awardedAmount).toBe(MESSAGES.amount)
    expect(errorsOf(form({ awardedAmount: "0" })).awardedAmount).toBe(MESSAGES.amount)
    expect(errorsOf(form({ awardedAmount: "lots" })).awardedAmount).toBe(MESSAGES.amount)
    expect(errorsOf(form({ awardedAmount: "" })).awardedAmount).toBe(MESSAGES.amount)
    expect(errorsOf(form({ awardedAmount: String(MAX_AMOUNT + 1) })).awardedAmount).toBe(MESSAGES.amountLarge)
    expect(parseGrantForm(form({ awardedAmount: String(MAX_AMOUNT) }), TODAY).ok).toBe(true)
  })
  it("refuses bad dates", () => {
    expect(errorsOf(form({ startsOn: "2027-02-30" })).startsOn).toBe(MESSAGES.date)
    expect(errorsOf(form({ startsOn: "" })).startsOn).toBe(MESSAGES.date)
    expect(errorsOf(form({ endsOn: "soon" })).endsOn).toBe(MESSAGES.date)
  })
  it("refuses an end before the start", () => {
    expect(errorsOf(form({ endsOn: "2026-12-31" })).endsOn).toBe(MESSAGES.endBeforeStart)
  })
  it("refuses a repeat without an end date", () => {
    expect(errorsOf(form({ repeatCadence: "monthly", endsOn: "" })).endsOn).toBe(MESSAGES.repeatNeedsEnd)
  })
  it("refuses a bad day or label on a repeat", () => {
    for (const day of ["0", "32", "", "x", "-1", "5.5"]) {
      expect(errorsOf(form({ repeatCadence: "quarterly", repeatDay: day })).repeatDay, day).toBe(MESSAGES.day)
    }
    expect(errorsOf(form({ repeatCadence: "monthly", repeatLabel: " " })).repeatLabel).toBe(MESSAGES.deadlineName)
    expect(errorsOf(form({ repeatCadence: "monthly", repeatLabel: "x".repeat(81) })).repeatLabel).toBe(MESSAGES.labelLong)
  })
  it("ignores day and label when there is no repeat", () => {
    expect(parseGrantForm(form({ repeatCadence: "", repeatDay: "99", repeatLabel: "" }), TODAY).ok).toBe(true)
  })
  it("refuses too many repeats", () => {
    const f = form({ repeatCadence: "monthly", startsOn: "2027-01-01", endsOn: "2037-02-01" })
    expect(errorsOf(f).repeatCadence).toBe(MESSAGES.tooManyRepeats)
    expect(parseGrantForm(form({ repeatCadence: "monthly", startsOn: "2027-01-01", endsOn: "2036-12-31" }), TODAY).ok).toBe(true)
  })
  it("refuses long text, a bad donor id and an unknown kind", () => {
    expect(errorsOf(form({ purpose: "x".repeat(121) })).purpose).toBe(MESSAGES.purposeLong)
    expect(errorsOf(form({ note: "x".repeat(501) })).note).toBe(MESSAGES.noteLong)
    expect(errorsOf(form({ donorId: "not-a-uuid" })).donorId).toBe(MESSAGES.saveFailed)
    expect(errorsOf(form({ kind: "loan" })).kind).toBe(MESSAGES.saveFailed)
  })
  it("keys one-off errors by row", () => {
    const e = errorsOf(
      form({
        oneOffs: [
          { title: "ok", dueOn: "2027-05-01", paymentFollowsAmount: "" },
          { title: "ok", dueOn: "2027-05-01", paymentFollowsAmount: "" },
          { title: " ", dueOn: "2027-13-01", paymentFollowsAmount: "-3" },
        ],
      })
    )
    expect(e["oneOffs.2.title"]).toBe(MESSAGES.deadlineName)
    expect(e["oneOffs.2.dueOn"]).toBe(MESSAGES.date)
    expect(e["oneOffs.2.paymentFollowsAmount"]).toBe(MESSAGES.amount)
    expect(e["oneOffs.0.title"]).toBeUndefined()
  })
  it("refuses more than twenty one-offs", () => {
    const rows = Array.from({ length: 21 }, () => ({ title: "x", dueOn: "2027-05-01", paymentFollowsAmount: "" }))
    expect(errorsOf(form({ oneOffs: rows })).oneOffs).toBe(MESSAGES.tooManyOneOffs)
    expect(parseGrantForm(form({ oneOffs: rows.slice(0, 20) }), TODAY).ok).toBe(true)
  })
  it("lists errors in form order", () => {
    const keys = Object.keys(errorsOf(form({ funderName: "", awardedAmount: "", startsOn: "" })))
    expect(keys).toEqual(["funderName", "awardedAmount", "startsOn"])
  })
})

describe("parsePaymentForm", () => {
  const ok = { amount: "10,000", receivedOn: "2026-11-20", dueItemId: "", note: "" }
  it("parses", () => {
    expect(parsePaymentForm({ ...ok, dueItemId: UUID, note: " Check " }, TODAY)).toEqual({
      ok: true, value: { amount: 10000, receivedOn: "2026-11-20", dueItemId: UUID, note: "Check" },
    })
    expect(parsePaymentForm({ ...ok, receivedOn: TODAY }, TODAY).ok).toBe(true)
  })
  it("refuses negatives, zero, bad and future dates, bad ids and long notes", () => {
    const err = (over: Partial<typeof ok>) => {
      const r = parsePaymentForm({ ...ok, ...over }, TODAY)
      return r.ok ? {} : r.errors
    }
    expect(err({ amount: "-1" }).amount).toBe(MESSAGES.amount)
    expect(err({ amount: "0" }).amount).toBe(MESSAGES.amount)
    expect(err({ amount: String(MAX_AMOUNT + 1) }).amount).toBe(MESSAGES.amountLarge)
    expect(err({ receivedOn: "2026-02-30" }).receivedOn).toBe(MESSAGES.date)
    expect(err({ receivedOn: "2026-12-07" }).receivedOn).toBe(MESSAGES.afterToday)
    expect(err({ dueItemId: "nope" }).dueItemId).toBe(MESSAGES.saveFailed)
    expect(err({ note: "x".repeat(501) }).note).toBe(MESSAGES.noteLong)
  })
})

describe("parseSentForm", () => {
  it("parses with and without a claim", () => {
    expect(parseSentForm({ sentOn: "2026-12-01", amountClaimed: "" }, TODAY)).toEqual({
      ok: true, value: { sentOn: "2026-12-01", amountClaimed: null },
    })
    expect(parseSentForm({ sentOn: TODAY, amountClaimed: "$10,600" }, TODAY)).toEqual({
      ok: true, value: { sentOn: TODAY, amountClaimed: 10600 },
    })
    expect(parseSentForm({ sentOn: TODAY, amountClaimed: "0" }, TODAY).ok).toBe(true)
  })
  it("refuses bad, future dates and bad claims", () => {
    const err = (over: { sentOn?: string; amountClaimed?: string }) => {
      const r = parseSentForm({ sentOn: TODAY, amountClaimed: "", ...over }, TODAY)
      return r.ok ? {} : r.errors
    }
    expect(err({ sentOn: "" }).sentOn).toBe(MESSAGES.date)
    expect(err({ sentOn: "2026-12-07" }).sentOn).toBe(MESSAGES.afterToday)
    expect(err({ amountClaimed: "-5" }).amountClaimed).toBe(MESSAGES.amountClaimed)
    expect(err({ amountClaimed: "abc" }).amountClaimed).toBe(MESSAGES.amountClaimed)
  })
})

describe("schemas", () => {
  const good = {
    funderName: "Lakeshore County", donorId: null, purpose: null, kind: "reimbursement", awardedAmount: 120000,
    startsOn: "2027-01-01", endsOn: "2027-12-31", repeat: null, note: null, oneOffs: [],
  }
  it("accept what the parsers produce", () => {
    expect(grantInputSchema.safeParse(good).success).toBe(true)
  })
  it("check ids as uuids", () => {
    expect(grantInputSchema.safeParse({ ...good, donorId: "x" }).success).toBe(false)
    expect(grantInputSchema.safeParse({ ...good, oneOffs: [{ id: "x", title: "t", dueOn: "2027-01-01", paymentFollowsAmount: null }] }).success).toBe(false)
    expect(paymentInputSchema.safeParse({ amount: 5, receivedOn: "2026-11-01", dueItemId: "x", note: null }).success).toBe(false)
    expect(paymentInputSchema.safeParse({ amount: 5, receivedOn: "2026-11-01", dueItemId: UUID, note: null }).success).toBe(true)
  })
  it("check the cross-field rules", () => {
    const r1 = grantInputSchema.safeParse({ ...good, endsOn: "2026-01-01" })
    expect(!r1.success && r1.error.issues[0].message).toBe(MESSAGES.endBeforeStart)
    const r2 = grantInputSchema.safeParse({ ...good, endsOn: null, repeat: { cadence: "monthly", day: 5, label: "x" } })
    expect(!r2.success && r2.error.issues[0].message).toBe(MESSAGES.repeatNeedsEnd)
    const r3 = grantInputSchema.safeParse({ ...good, endsOn: "2040-01-01", repeat: { cadence: "monthly", day: 5, label: "x" } })
    expect(!r3.success && r3.error.issues[0].message).toBe(MESSAGES.tooManyRepeats)
    expect(grantInputSchema.safeParse({ ...good, awardedAmount: -1 }).success).toBe(false)
    expect(grantInputSchema.safeParse({ ...good, startsOn: "2027-02-30" }).success).toBe(false)
  })
  it("refuse a future day only through the for-today versions", () => {
    const pay = { amount: 5, receivedOn: "2026-12-07", dueItemId: null, note: null }
    expect(paymentInputSchema.safeParse(pay).success).toBe(true)
    expect(paymentInputSchemaFor(TODAY).safeParse(pay).success).toBe(false)
    const sent = { sentOn: "2026-12-07", amountClaimed: null }
    expect(sentInputSchema.safeParse(sent).success).toBe(true)
    expect(sentInputSchemaFor(TODAY).safeParse(sent).success).toBe(false)
    expect(sentInputSchemaFor(TODAY).safeParse({ sentOn: TODAY, amountClaimed: 0 }).success).toBe(true)
    expect(sentInputSchema.safeParse({ sentOn: TODAY, amountClaimed: -1 }).success).toBe(false)
  })
})
