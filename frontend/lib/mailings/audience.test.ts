import { describe, expect, it } from "vitest"

import {
  audienceLabel,
  countSentence,
  emptySentence,
  gaveLastYearNotThis,
  isIsoDate,
  leftOutSentence,
  quickRange,
  reportGroupCriteria,
  resolveAudience,
  toAudiencePreview,
} from "./audience"
import type { Candidate, LeftOut } from "./types"
import type { StoredReport } from "@/lib/reports-v2/types"

const c = (donorId: string, name: string, email: string | null, firstName: string | null = null): Candidate => ({
  donorId,
  name,
  firstName,
  email,
})
const none = new Set<string>()
const zero: LeftOut = { noEmail: 0, invalidEmail: 0, optedOut: 0, excluded: 0, sharedAddress: 0, extraInvalid: 0 }

describe("resolveAudience", () => {
  it("makes one recipient per address, sorted by name", () => {
    const r = resolveAudience({
      candidates: [c("3", "zed", "z@x.org"), c("1", "Alma", "a@x.org", "Alma"), c("2", "bob", "b@x.org")],
      extraEmails: [],
      excludedDonorIds: [],
      optedOut: none,
    })
    expect(r.recipients.map((x) => x.name)).toEqual(["Alma", "bob", "zed"])
    expect(r.recipients[0]).toEqual({ email: "a@x.org", key: "a@x.org", name: "Alma", firstName: "Alma", donorIds: ["1"] })
    expect(r.leftOut).toEqual(zero)
    expect(r.overCap).toBe(false)
  })

  it("is stable on equal names", () => {
    const r = resolveAudience({
      candidates: [c("b", "Sam", "s2@x.org"), c("a", "sam", "s1@x.org")],
      extraEmails: [],
      excludedDonorIds: [],
      optedOut: none,
    })
    expect(r.recipients.map((x) => x.email)).toEqual(["s1@x.org", "s2@x.org"])
  })

  it("counts people with no or invalid addresses", () => {
    const r = resolveAudience({
      candidates: [c("1", "A", null), c("2", "B", "  "), c("3", "C", "nope"), c("4", "D", "d@x.org\nBcc: e@x.org"), c("5", "E", "e@x.org")],
      extraEmails: [],
      excludedDonorIds: [],
      optedOut: none,
    })
    expect(r.leftOut.noEmail).toBe(2)
    expect(r.leftOut.invalidEmail).toBe(2)
    expect(r.recipients.map((x) => x.email)).toEqual(["e@x.org"])
  })

  it("sends one email to a shared address and counts the others", () => {
    const r = resolveAudience({
      candidates: [c("2", "Zoe Lee", "Home@x.org", "Zoe"), c("1", "Al Lee", "home@x.org", "Al"), c("3", "Cy Lee", "HOME@x.org")],
      extraEmails: [],
      excludedDonorIds: [],
      optedOut: none,
    })
    expect(r.recipients).toHaveLength(1)
    expect(r.recipients[0].name).toBe("Al Lee")
    expect(r.recipients[0].firstName).toBe("Al")
    expect(r.recipients[0].donorIds).toEqual(["1", "3", "2"])
    expect(r.leftOut.sharedAddress).toBe(2)
  })

  it("leaves out unticked people and gives an all-excluded address nothing", () => {
    const r = resolveAudience({
      candidates: [c("1", "A", "h@x.org"), c("2", "B", "h@x.org"), c("3", "C", "c@x.org")],
      extraEmails: [],
      excludedDonorIds: ["1", "2"],
      optedOut: none,
    })
    expect(r.recipients.map((x) => x.email)).toEqual(["c@x.org"])
    expect(r.leftOut.excluded).toBe(2)
    expect(r.leftOut.sharedAddress).toBe(0)
  })

  it("moves the primary to the next donor when the first is unticked", () => {
    const r = resolveAudience({
      candidates: [c("1", "A", "h@x.org", "A"), c("2", "B", "h@x.org", "B")],
      extraEmails: [],
      excludedDonorIds: ["1"],
      optedOut: none,
    })
    expect(r.recipients[0].firstName).toBe("B")
    expect(r.recipients[0].donorIds).toEqual(["2"])
    expect(r.leftOut.sharedAddress).toBe(0)
  })

  it("counts every donor on an opted-out address", () => {
    const r = resolveAudience({
      candidates: [c("1", "A", "Out@x.org"), c("2", "B", "out@x.org"), c("3", "C", "in@x.org")],
      extraEmails: [],
      excludedDonorIds: [],
      optedOut: new Set(["out@x.org"]),
    })
    expect(r.leftOut.optedOut).toBe(2)
    expect(r.recipients.map((x) => x.email)).toEqual(["in@x.org"])
  })

  it("adds typed addresses after the donors, merging repeats", () => {
    const r = resolveAudience({
      candidates: [c("1", "Zed", "z@x.org")],
      extraEmails: ["new@x.org", "Z@x.org", "new@X.org", "bad", "gone@x.org", "other@x.org"],
      excludedDonorIds: [],
      optedOut: new Set(["gone@x.org"]),
    })
    expect(r.recipients.map((x) => x.email)).toEqual(["z@x.org", "new@x.org", "other@x.org"])
    expect(r.recipients[1]).toEqual({ email: "new@x.org", key: "new@x.org", name: "new@x.org", firstName: null, donorIds: [] })
    expect(r.leftOut.extraInvalid).toBe(1)
    expect(r.leftOut.optedOut).toBe(1)
    expect(r.leftOut.sharedAddress).toBe(0)
  })

  it("flags more than the cap but keeps the full list", () => {
    const candidates = Array.from({ length: 6 }, (_, i) => c(String(i), `P${i}`, `p${i}@x.org`))
    const r = resolveAudience({ candidates, extraEmails: [], excludedDonorIds: [], optedOut: none, cap: 5 })
    expect(r.overCap).toBe(true)
    expect(r.recipients).toHaveLength(6)
    expect(resolveAudience({ candidates, extraEmails: [], excludedDonorIds: [], optedOut: none, cap: 6 }).overCap).toBe(false)
  })

  it("does not change its inputs", () => {
    const candidates = [c("2", "B", "b@x.org"), c("1", "A", "a@x.org")]
    resolveAudience({ candidates, extraEmails: [], excludedDonorIds: [], optedOut: none })
    expect(candidates.map((x) => x.donorId)).toEqual(["2", "1"])
  })
})

describe("toAudiencePreview", () => {
  it("lists who goes and who was unticked", () => {
    const candidates = [c("1", "Bea", "b@x.org"), c("2", "Al", "a@x.org"), c("3", "Cy", null), c("4", "Di", "bad")]
    const resolved = resolveAudience({ candidates, extraEmails: [], excludedDonorIds: ["2", "3", "4"], optedOut: none })
    const p = toAudiencePreview(resolved, candidates, ["2", "3", "4"])
    expect(p.count).toBe(1)
    expect(p.people).toEqual([{ key: "b@x.org", email: "b@x.org", name: "Bea", donorIds: ["1"] }])
    expect(p.excluded).toEqual([{ key: "a@x.org", email: "a@x.org", name: "Al", donorIds: ["2"] }])
    expect(p.overCap).toBe(false)
    expect(p.leftOut).toBe(resolved.leftOut)
  })
})

describe("sentences", () => {
  it("counts", () => {
    expect(countSentence(1)).toBe("1 person.")
    expect(countSentence(412)).toBe("412 people.")
    expect(countSentence(1234)).toBe("1,234 people.")
  })

  it("says who is left out", () => {
    expect(leftOutSentence(zero)).toBeNull()
    expect(leftOutSentence({ ...zero, noEmail: 9, optedOut: 3, sharedAddress: 2 })).toBe(
      "9 have no email address, 3 have unsubscribed and 2 share an address with someone else, so they are left out.",
    )
    expect(leftOutSentence({ ...zero, noEmail: 1 })).toBe("1 has no email address, so they are left out.")
    expect(leftOutSentence({ ...zero, noEmail: 9, invalidEmail: 2, optedOut: 3, sharedAddress: 2, excluded: 4 })).toBe(
      "9 have no email address, 2 have an address that is not valid, 3 have unsubscribed, 2 share an address with someone else and 4 were unticked, so they are left out.",
    )
    expect(leftOutSentence({ ...zero, invalidEmail: 1, optedOut: 1 })).toBe("1 has an address that is not valid and 1 has unsubscribed, so they are left out.")
    expect(leftOutSentence({ ...zero, sharedAddress: 1, excluded: 1 })).toBe("1 shares an address with someone else and 1 was unticked, so they are left out.")
  })

  it("says typed addresses that are not valid", () => {
    expect(leftOutSentence({ ...zero, extraInvalid: 1 })).toBe("1 typed address is not valid.")
    expect(leftOutSentence({ ...zero, extraInvalid: 3 })).toBe("3 typed addresses are not valid.")
    expect(leftOutSentence({ ...zero, noEmail: 2, extraInvalid: 3 })).toBe(
      "2 have no email address, so they are left out. 3 typed addresses are not valid.",
    )
  })

  it("explains an empty result", () => {
    const empty = { recipients: [], leftOut: zero, overCap: false }
    expect(emptySentence(empty, 0)).toBe("Nobody matches that yet.")
    expect(emptySentence(empty, 3)).toBe("All 3 people in this group have unsubscribed or have no email address.")
    expect(emptySentence(empty, 1)).toBe("The 1 person in this group has unsubscribed or has no email address.")
  })
})

describe("audienceLabel", () => {
  it("names each group", () => {
    expect(audienceLabel({ kind: "everyone" }, {}, 0)).toBe("Everyone with an email address")
    expect(audienceLabel({ kind: "tag", tagId: "t" }, { tag: "Board" }, 0)).toBe("People tagged Board")
    expect(audienceLabel({ kind: "tag", tagId: "t" }, {}, 0)).toBe("People with a tag")
    expect(audienceLabel({ kind: "owner", userId: "u" }, { owner: "Dana" }, 0)).toBe("People Dana looks after")
    expect(audienceLabel({ kind: "owner", userId: "u" }, { owner: "Dana", ownerIsViewer: true }, 0)).toBe("People you look after")
    expect(audienceLabel({ kind: "owner", userId: "u" }, {}, 0)).toBe("People a teammate looks after")
    expect(audienceLabel({ kind: "gave_last_year_not_this" }, {}, 0)).toBe("People who gave last year and not yet this year")
    expect(audienceLabel({ kind: "major_gifts" }, {}, 0)).toBe("The Major gifts list")
    expect(audienceLabel({ kind: "report", reportId: "r" }, { report: "Lapsed 2025" }, 0)).toBe("Saved report: Lapsed 2025")
    expect(audienceLabel({ kind: "report", reportId: "r" }, {}, 0)).toBe("A saved report")
  })
  it("words the dates", () => {
    expect(audienceLabel({ kind: "gave_between", from: "2026-11-01", to: "2026-11-30" }, {}, 0)).toBe(
      "People who gave between November 1 and November 30, 2026",
    )
    expect(audienceLabel({ kind: "gave_between", from: "2025-11-01", to: "2026-01-15" }, {}, 0)).toBe(
      "People who gave between November 1, 2025 and January 15, 2026",
    )
    expect(audienceLabel({ kind: "gave_between", from: "2026-11-04", to: "2026-11-04" }, {}, 0)).toBe("People who gave on November 4, 2026")
  })
  it("adds typed addresses", () => {
    expect(audienceLabel({ kind: "everyone" }, {}, 2)).toBe("Everyone with an email address and 2 added addresses")
    expect(audienceLabel({ kind: "everyone" }, {}, 1)).toBe("Everyone with an email address and 1 added address")
    expect(audienceLabel(null, {}, 2)).toBe("2 added addresses")
    expect(audienceLabel(null, {}, 1)).toBe("1 added address")
    expect(audienceLabel(null, {}, 0)).toBe("")
  })
})

describe("dates", () => {
  it("knows real calendar dates", () => {
    expect(isIsoDate("2026-02-28")).toBe(true)
    expect(isIsoDate("2028-02-29")).toBe(true)
    expect(isIsoDate("2026-02-29")).toBe(false)
    expect(isIsoDate("2026-13-01")).toBe(false)
    expect(isIsoDate("2026-1-01")).toBe(false)
    expect(isIsoDate("2026-11-04T00:00:00Z")).toBe(false)
    expect(isIsoDate("")).toBe(false)
  })

  it("makes the quick ranges from a local date", () => {
    expect(quickRange("last_month", "2026-12-04")).toEqual({ from: "2026-11-01", to: "2026-11-30" })
    expect(quickRange("last_month", "2026-01-15")).toEqual({ from: "2025-12-01", to: "2025-12-31" })
    expect(quickRange("last_month", "2028-03-31")).toEqual({ from: "2028-02-01", to: "2028-02-29" })
    expect(quickRange("this_year", "2026-12-04")).toEqual({ from: "2026-01-01", to: "2026-12-04" })
    expect(quickRange("last_year", "2026-12-04")).toEqual({ from: "2025-01-01", to: "2025-12-31" })
  })

  it("finds people whose last gift was last year", () => {
    expect(gaveLastYearNotThis("2025-12-31", "2026-01-01")).toBe(true)
    expect(gaveLastYearNotThis("2025-06-01T10:00:00Z", "2026-12-04")).toBe(true)
    expect(gaveLastYearNotThis("2026-01-01", "2026-12-04")).toBe(false)
    expect(gaveLastYearNotThis("2024-12-31", "2026-12-04")).toBe(false)
    expect(gaveLastYearNotThis(null, "2026-12-04")).toBe(false)
    expect(gaveLastYearNotThis("garbage", "2026-12-04")).toBe(false)
  })
})

describe("reportGroupCriteria", () => {
  const base: StoredReport = {
    id: "r1",
    title: "A report",
    type: "CSV",
    createdAt: "2026-03-11T00:00:00Z",
    createdBy: null,
    visibility: "shared",
    folderId: null,
    source: "v2",
    filters: null,
    v2: null,
    selectedColumns: null,
    listColumns: null,
  }
  const tagged = { conditions: [{ kind: "zip", text: "328" }] }

  it("a report with conditions is a group, with those conditions", () => {
    expect(reportGroupCriteria({ ...base, v2: tagged })).toEqual(tagged)
  })

  it("a list with conditions is a group like any report", () => {
    expect(reportGroupCriteria({ ...base, v2: tagged, listColumns: ["email", "phone"] })).toEqual(tagged)
  })

  it("a list of everyone (no conditions) is not a group: its name must not stand for the whole organisation", () => {
    expect(reportGroupCriteria({ ...base, v2: { conditions: [] }, listColumns: ["email", "phone"] })).toBeNull()
  })

  it("a fixed copy is not a group", () => {
    expect(reportGroupCriteria({ ...base, source: null, filters: [{ field: "state", operator: "is_exactly", value: "ND" }] })).toBeNull()
  })

  it("a v1 donor-list report is not a group", () => {
    expect(reportGroupCriteria({ ...base, type: "crm", v2: tagged })).toBeNull()
  })
})
