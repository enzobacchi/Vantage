import { describe, expect, it } from "vitest"

import {
  milestoneEmailHtml,
  newDonationEmailHtml,
  passwordResetEmailHtml,
  systemAlertEmailHtml,
  teamActivityEmailHtml,
  trialEndingEmailHtml,
  weeklyDigestEmailHtml,
  welcomeTrialEmailHtml,
} from "./email-templates"

const HOSTILE = `<b>"x"&</b>`
const FORBIDDEN = [
  "#007A" + "3F",
  "#21E0" + "D6",
  "linear-" + "gradient",
  "Inter",
  "#18181b",
  "#52525b",
  "#71717a",
  "#a1a1aa",
  "#e4e4e7",
  "The Vantage Team",
]

const AI = {
  givingOverview: HOSTILE,
  notableActivity: [HOSTILE],
  donorHealth: HOSTILE,
  recommendedActions: [HOSTILE],
}
const STATS = { donationCount: 2, donationTotal: 150, newDonorCount: 1, milestoneDonors: [HOSTILE] }

const builders: Record<string, string> = {
  passwordReset: passwordResetEmailHtml("https://example.test/reset?a=1&b=2"),
  welcome: welcomeTrialEmailHtml({ firstName: HOSTILE, trialEndsAt: "2027-01-01T00:00:00Z", trialDurationDays: 14, appUrl: "https://example.test" }),
  trialEnding: trialEndingEmailHtml({ firstName: HOSTILE, trialEndsAt: "2027-01-01T00:00:00Z", upgradeUrl: "https://example.test/up" }),
  newDonation: newDonationEmailHtml(HOSTILE, 25, HOSTILE, "https://example.test/d"),
  milestone: milestoneEmailHtml(HOSTILE, 1000, 1200, "https://example.test/d"),
  teamActivity: teamActivityEmailHtml(HOSTILE, HOSTILE, HOSTILE),
  systemAlert: systemAlertEmailHtml(HOSTILE, HOSTILE),
  digestPlain: weeklyDigestEmailHtml(HOSTILE, STATS),
  digestQuiet: weeklyDigestEmailHtml("Org", { donationCount: 0, donationTotal: 0, newDonorCount: 0, milestoneDonors: [] }),
  digestAi: weeklyDigestEmailHtml(HOSTILE, STATS, AI),
}

describe("email templates", () => {
  for (const [name, html] of Object.entries(builders)) {
    it(`${name}: new look, no old styling`, () => {
      for (const bad of FORBIDDEN) expect(html).not.toContain(bad)
      expect(html).toContain("Vantage · See who needs you.")
    })
    it(`${name}: hostile text is escaped exactly once`, () => {
      expect(html).not.toContain("&amp;lt;")
      expect(html).not.toContain("&amp;amp;")
      expect(html).not.toContain("<b>")
    })
  }

  it("shows hostile text escaped in the body", () => {
    expect(builders.newDonation).toContain("&lt;b&gt;&quot;x&quot;&amp;&lt;/b&gt;")
  })

  it("digest with an AI summary is headed by Scout in serif", () => {
    expect(builders.digestAi).toContain("Scout's week in review")
    expect(builders.digestAi).toContain("Georgia")
    expect(builders.digestPlain).not.toContain("Scout's week in review")
  })

  it("quiet week line", () => {
    expect(builders.digestQuiet).toContain("It was a quiet week. No new gifts or donors.")
  })
})

describe("trial-ending email", () => {
  it("states today's prices from the plan table", () => {
    expect(builders.trialEnding).toContain("Plans start at $59 a month, or $590 a year.")
    expect(builders.trialEnding).not.toContain("$49")
  })

  it("links to the billing page it was given", () => {
    const html = trialEndingEmailHtml({
      firstName: "Ann",
      trialEndsAt: "2027-01-01T00:00:00Z",
      upgradeUrl: "https://example.test/settings?tab=billing&interval=annual",
    })
    expect(html).toContain("https://example.test/settings?tab=billing&amp;interval=annual")
  })
})

