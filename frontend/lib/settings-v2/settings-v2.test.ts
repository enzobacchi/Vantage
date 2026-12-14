import { describe, expect, it } from "vitest"

import { activitySentence, groupsWritten, isActivityGroup } from "./activity"
import { mayOpen, roleOf, settingsGroups, settingsView } from "./nav"
import {
  activityWhen,
  dayLabel,
  einProblem,
  inviteLine,
  joinedLine,
  keyMadeLine,
  lastUsedLine,
  orgNameProblem,
  showingLine,
} from "./words"

const UTC = "UTC"
const NOW = new Date("2026-12-10T15:00:00.000Z")

describe("roles and the side list", () => {
  it("reads an unknown role as member", () => {
    expect(roleOf("owner")).toBe("owner")
    expect(roleOf("admin")).toBe("admin")
    expect(roleOf("viewer")).toBe("member")
    expect(roleOf(null)).toBe("member")
  })

  it("shows API keys to owners and admins only", () => {
    const tabs = (role: "owner" | "admin" | "member") => settingsGroups(role).flatMap((g) => g.rows.map((r) => r.tab))
    expect(tabs("owner")).toContain("api-keys")
    expect(tabs("admin")).toContain("api-keys")
    expect(tabs("member")).not.toContain("api-keys")
    expect(tabs("member")).toContain("audit-log")
    expect(mayOpen("api-keys", "member")).toBe(false)
  })

  it("lists the groups in order, Connections never among them", () => {
    expect(settingsGroups("owner").map((g) => g.label)).toEqual(["You", "Organisation", "Advanced"])
    expect(settingsGroups("owner").flatMap((g) => g.rows.map((r) => r.tab))).not.toContain("integrations")
  })
})

describe("settingsView", () => {
  it("opens Connections on its own for tab=integrations", () => {
    expect(settingsView("integrations", "member")).toEqual({ kind: "connections" })
  })
  it("opens Profile, implicitly, with no tab", () => {
    expect(settingsView(null, "owner")).toEqual({ kind: "page", tab: "profile", implicit: true })
    expect(settingsView("", "owner")).toEqual({ kind: "page", tab: "profile", implicit: true })
  })
  it("opens the tab asked for, and Profile for one that is unknown or not allowed", () => {
    expect(settingsView("billing", "member")).toEqual({ kind: "page", tab: "billing", implicit: false })
    expect(settingsView("api-keys", "member")).toEqual({ kind: "page", tab: "profile", implicit: false })
    expect(settingsView("nonsense", "owner")).toEqual({ kind: "page", tab: "profile", implicit: false })
  })
  it("sends the pages that moved to Giving, Donors and Mailings, for every role", () => {
    expect(settingsView("donation-options", "member")).toEqual({
      kind: "moved",
      href: "/dashboard?view=donations&funds=1",
    })
    expect(settingsView("custom-fields", "owner")).toEqual({ kind: "moved", href: "/dashboard?view=donor-crm&fields=1" })
    const tabs = settingsGroups("owner").flatMap((g) => g.rows.map((r) => r.tab as string))
    expect(tabs).not.toContain("donation-options")
    expect(tabs).not.toContain("custom-fields")
    expect(settingsView("email-templates", "member")).toEqual({ kind: "moved", href: "/dashboard/mailings?tab=templates" })
    expect(tabs).not.toContain("email-templates")
    expect(settingsView("year-end", "member")).toEqual({ kind: "moved", href: "/dashboard/mailings?tab=statements" })
    expect(tabs).not.toContain("year-end")
  })
})

describe("dates", () => {
  it("leaves the year out within the current year", () => {
    expect(dayLabel("2026-12-04T10:00:00.000Z", NOW, UTC)).toBe("December 4")
    expect(dayLabel("2025-03-04T10:00:00.000Z", NOW, UTC)).toBe("March 4, 2025")
  })
  it("says when someone joined and when an invite runs out", () => {
    expect(joinedLine("2026-03-15T10:00:00.000Z", UTC)).toBe("Joined March 2026")
    expect(inviteLine("2026-12-09T10:00:00.000Z", "2026-12-11T10:00:00.000Z", NOW, UTC)).toBe(
      "Sent December 9, link works until December 11"
    )
  })
  it("says who made a key and when it was last used", () => {
    expect(keyMadeLine("2026-12-02T10:00:00.000Z", "Jane", NOW, UTC)).toBe("Made December 2 by Jane")
    expect(keyMadeLine("2026-12-02T10:00:00.000Z", null, NOW, UTC)).toBe("Made December 2")
    expect(lastUsedLine(null, NOW, UTC)).toBe("Never used")
    expect(lastUsedLine("2026-12-10T01:00:00.000Z", NOW, UTC)).toBe("Last used today")
    expect(lastUsedLine("2026-12-09T23:00:00.000Z", NOW, UTC)).toBe("Last used yesterday")
    expect(lastUsedLine("2026-12-04T23:00:00.000Z", NOW, UTC)).toBe("Last used December 4")
  })
  it("reads today and yesterday in the viewer's time zone", () => {
    expect(activityWhen("2026-12-10T14:14:00.000Z", NOW, UTC)).toBe("Today at 2:14 pm")
    expect(activityWhen("2026-12-09T09:05:00.000Z", NOW, UTC)).toBe("Yesterday at 9:05 am")
    expect(activityWhen("2026-12-04T09:05:00.000Z", NOW, UTC)).toBe("December 4")
    // 03:00Z on the 10th is still the 9th in Los Angeles
    expect(activityWhen("2026-12-10T03:00:00.000Z", NOW, "America/Los_Angeles")).toBe("Yesterday at 7:00 pm")
  })
  it("counts the rows shown", () => {
    expect(showingLine(0, 25, 312)).toBe("Showing 1–25 of 312")
    expect(showingLine(12, 25, 312)).toBe("Showing 301–312 of 312")
  })
})

describe("checks", () => {
  it("accepts an empty tax ID or 12-3456789", () => {
    expect(einProblem("")).toBeNull()
    expect(einProblem("12-3456789")).toBeNull()
    expect(einProblem("123456789")).not.toBeNull()
  })
  it("needs a name of 120 characters or fewer", () => {
    expect(orgNameProblem("  ")).not.toBeNull()
    expect(orgNameProblem("x".repeat(121))).not.toBeNull()
    expect(orgNameProblem("Grace Ministries")).toBeNull()
  })
})

describe("activity", () => {
  it("offers only groups that have been written", () => {
    expect(groupsWritten(["donor", "api_key", "unknown"])).toEqual(["people", "api-keys"])
    expect(groupsWritten([])).toEqual([])
  })
  it("knows its group ids", () => {
    expect(isActivityGroup("people")).toBe(true)
    expect(isActivityGroup("donor")).toBe(false)
  })
  it("uses the stored sentence, else plain words with no underscore", () => {
    expect(activitySentence({ summary: "Merged two people", action: "merge", entity_type: "donor" })).toBe(
      "Merged two people"
    )
    expect(activitySentence({ summary: "", action: "email_send", entity_type: "api_key" })).toBe(
      "Email send on an API key"
    )
    expect(activitySentence({ summary: null, action: "org_feature.enabled", entity_type: "some_thing" })).toBe(
      "Org feature enabled on a some thing"
    )
  })
})
