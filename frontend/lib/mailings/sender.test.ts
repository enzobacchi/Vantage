import { describe, expect, it } from "vitest"

import { buildIdentity, domainOf, formatFrom, headerSafeName, isDomain, slugify } from "./sender"
import type { SenderSettings } from "./types"

const settings: SenderSettings = {
  senderName: "Sample Outreach",
  postalAddress: "1 Main St",
  givingUrl: null,
  slug: "sample-outreach",
  ownDomain: null,
}

describe("slugify", () => {
  it("never hands out a role address or Vantage's own name", () => {
    expect(slugify("Support")).toBe("support-org")
    expect(slugify("Postmaster")).toBe("postmaster-org")
    expect(slugify("No Reply")).toBe("no-reply-org")
    expect(slugify("Vantage")).toBe("vantage-org")
    expect(slugify("Support Network")).toBe("support-network")
  })
  it("makes a short safe name", () => {
    expect(slugify("Sample Outreach")).toBe("sample-outreach")
    expect(slugify("  St. Mary's -- Food & Clothing Ministry!  ")).toBe("st-mary-s-food-clothing-ministry")
    expect(slugify("Église de Noël")).toBe("eglise-de-noel")
  })
  it("keeps to 3 to 40 characters, starting and ending with a letter or digit", () => {
    const long = slugify("a".repeat(30) + " " + "b".repeat(30))
    expect(long.length).toBeLessThanOrEqual(40)
    expect(long).toMatch(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/)
    expect(slugify("x".repeat(39) + "-y")).toMatch(/[a-z0-9]$/)
    expect(slugify("a")).toBe("a-org")
    expect(slugify("ab")).toBe("ab-org")
  })
  it("falls back when nothing usable remains", () => {
    expect(slugify("")).toBe("org")
    expect(slugify("!!!")).toBe("org")
    expect(slugify("日本語")).toBe("org")
  })
  it("never lets markup or separators through", () => {
    expect(slugify("a@b.org\r\nBcc: x")).toBe("a-b-org-bcc-x")
  })
})

describe("domainOf and isDomain", () => {
  it("reads the domain", () => {
    expect(domainOf("Dana@Example.ORG")).toBe("example.org")
    expect(domainOf("nope")).toBeNull()
    expect(domainOf("a@b@c.org")).toBeNull()
  })
  it("accepts plain host names only", () => {
    expect(isDomain("example.org")).toBe(true)
    expect(isDomain("mail.example.org")).toBe(true)
    for (const bad of ["example", "https://example.org", "example.org/x", "example.org:8080", "exa mple.org", "-a.org", "a..org", "a.org.", "", "a_b.org", "x@example.org"]) {
      expect(isDomain(bad), bad).toBe(false)
    }
    expect(isDomain(`${"a".repeat(250)}.org`)).toBe(false)
  })
})

describe("buildIdentity", () => {
  const base = { userName: "Dana Whitfield", userEmail: "dana@example.org", settings, platformDomain: "mail.vantage.test" }

  it("comes from the person and the organisation, replies to the person", () => {
    expect(buildIdentity({ ...base, style: "person" })).toEqual({
      fromName: "Dana Whitfield, Sample Outreach",
      fromEmail: "sample-outreach@mail.vantage.test",
      replyTo: "dana@example.org",
    })
  })
  it("uses just the organisation when there is no name or the style is org", () => {
    expect(buildIdentity({ ...base, style: "person", userName: "  " }).fromName).toBe("Sample Outreach")
    expect(buildIdentity({ ...base, style: "org" }).fromName).toBe("Sample Outreach")
  })
  it("sends as the person only when their address is on the verified domain", () => {
    const own = { ...settings, ownDomain: "example.org" }
    expect(buildIdentity({ ...base, style: "person", settings: own }).fromEmail).toBe("dana@example.org")
    expect(buildIdentity({ ...base, style: "org", settings: own }).fromEmail).toBe("dana@example.org")
    expect(buildIdentity({ ...base, style: "person", settings: own, userEmail: "dana@gmail.com" }).fromEmail).toBe(
      "sample-outreach@mail.vantage.test",
    )
    expect(buildIdentity({ ...base, style: "person", settings: own, userEmail: "Dana@EXAMPLE.org" }).fromEmail).toBe("Dana@EXAMPLE.org")
  })
})

describe("headerSafeName", () => {
  it("removes anything that could break a header", () => {
    expect(headerSafeName('Dana\r\nBcc: x@y.org')).toBe("DanaBcc: x@y.org")
    expect(headerSafeName('A "B" <c> \\ d')).toBe("A B c d")
    expect(headerSafeName("a\tb\u0000c\u007f")).toBe("abc")
    expect(headerSafeName("  many    spaces  ")).toBe("many spaces")
  })
  it("caps and never returns empty", () => {
    expect(headerSafeName("x".repeat(300))).toHaveLength(100)
    expect(headerSafeName("")).toBe("Vantage")
    expect(headerSafeName('<>"\\')).toBe("Vantage")
  })
})

describe("formatFrom", () => {
  it("quotes the name", () => {
    expect(formatFrom({ fromName: "Dana Whitfield, Sample Outreach", fromEmail: "dana@example.org", replyTo: "d@x.org" })).toBe(
      '"Dana Whitfield, Sample Outreach" <dana@example.org>',
    )
  })
  it("sanitises the name and refuses a bad address", () => {
    expect(formatFrom({ fromName: 'Evil"\r\nBcc: x@y.org', fromEmail: "a@x.org", replyTo: "" })).toBe('"EvilBcc: x@y.org" <a@x.org>')
    expect(formatFrom({ fromName: "A", fromEmail: "a@x.org>\r\nBcc: z@z.org", replyTo: "" })).toBe("")
    expect(formatFrom({ fromName: "A", fromEmail: "", replyTo: "" })).toBe("")
  })
})
