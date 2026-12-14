import { describe, expect, it } from "vitest"

import { cleanBookingUrl, founderWelcomeEmail, isTestAddress, signupHeadsUpEmail, stalledTrialEmail } from "./emails"
import { cleanPhone } from "./phone"

const HOSTILE = `<b>"x"&</b>`

const welcome = (over: Partial<Parameters<typeof founderWelcomeEmail>[0]> = {}) =>
  founderWelcomeEmail({
    firstName: "Sarah",
    orgName: "Riverside Farm Institute",
    trialEndsAt: "2026-12-22T15:00:00Z",
    trialDurationDays: 14,
    signInUrl: "https://app.example.test/login",
    photoUrl: "https://app.example.test/email/enzo.jpg",
    bookingUrl: null,
    ...over,
  })

const headsUp = (over: Partial<Parameters<typeof signupHeadsUpEmail>[0]> = {}) =>
  signupHeadsUpEmail({
    fullName: "Sarah Miller",
    email: "sarah@riverside.org",
    phone: "(269) 555-0100",
    orgName: "Riverside Farm Institute",
    trialTier: "growth",
    signedUpAt: new Date("2026-12-08T17:30:00Z"),
    ...over,
  })

describe("cleanPhone", () => {
  it("keeps an ordinary number with an extension", () => {
    expect(cleanPhone(" (269) 555-0100  ext 12 ")).toBe("(269) 555-0100 ext 12")
    expect(cleanPhone("+1 269.555.0100")).toBe("+1 269.555.0100")
  })
  it("drops anything that is not a phone number", () => {
    expect(cleanPhone("N/A")).toBeNull()
    expect(cleanPhone("call me")).toBeNull()
    expect(cleanPhone("12345")).toBeNull()
    expect(cleanPhone(42)).toBeNull()
    expect(cleanPhone(undefined)).toBeNull()
    expect(cleanPhone("")).toBeNull()
  })
  it("strips stray characters and caps the length at 30", () => {
    expect(cleanPhone("269<script>5550100")).toBe("2695550100")
    expect(cleanPhone("1".repeat(40))).toHaveLength(30)
    expect(cleanPhone("123456789012345678901234567 ext 1")).toBe("123456789012345678901234567")
    expect(cleanPhone("123 x 4567")).toBeNull()
  })
})

describe("isTestAddress", () => {
  it("spots test and demo addresses", () => {
    for (const a of ["owner@sample.local", "a@example.com", "A@EXAMPLE.ORG", "x@example.net", "y@foo.test", "z@foo.example", "q@foo.invalid"]) {
      expect(isTestAddress(a), a).toBe(true)
    }
  })
  it("lets real addresses through", () => {
    for (const a of ["sarah@riverside.org", "pastor@gmail.com", "a@notexample.com", "a@example.com.au"]) {
      expect(isTestAddress(a), a).toBe(false)
    }
  })
})

describe("cleanBookingUrl", () => {
  it("keeps an https address", () => {
    expect(cleanBookingUrl(" https://calendar.app.google/abc123 ")).toBe("https://calendar.app.google/abc123")
  })
  it("ignores anything else", () => {
    for (const raw of [undefined, "", "  ", "http://calendar.example.test/x", "javascript:alert(1)", "not a url", "calendar.app.google/abc"]) {
      expect(cleanBookingUrl(raw), String(raw)).toBeNull()
    }
  })
})

describe("founderWelcomeEmail: the ask", () => {
  const BOOKING = "https://calendar.app.google/abc?x=1&y=2"

  it("offers a call and a booking link when there is one", () => {
    const e = welcome({ bookingUrl: BOOKING })
    expect(e.html).toContain('href="https://calendar.app.google/abc?x=1&amp;y=2"')
    expect(e.html).toContain(">pick a time that suits you</a>")
    expect(e.text).toContain(
      "Just reply and tell me what you use. If it's easier, we can bring your list in together on a quick call (pick a time that suits you: " + BOOKING + "). I read every reply myself."
    )
  })

  it("reads without a link when there is none", () => {
    const e = welcome()
    expect(e.text).toContain(
      "Just reply and tell me what you use. If it's easier, we can bring your list in together on a quick call. I read every reply myself."
    )
    expect(e.html).not.toContain("pick a time")
  })

  it("never asks for donor data by email", () => {
    for (const bookingUrl of [null, BOOKING]) {
      const e = welcome({ bookingUrl })
      expect(e.text.toLowerCase()).not.toContain("send me")
      expect(e.html.toLowerCase()).not.toContain("send me")
    }
  })
})

describe("founderWelcomeEmail", () => {
  it("greets them by name and names their organisation", () => {
    const e = welcome()
    expect(e.subject).toBe("Welcome to Vantage, Sarah")
    expect(e.text).toContain("Hi Sarah,")
    expect(e.text).toContain("I saw that Riverside Farm Institute just joined")
    expect(e.text).toContain("Just reply and tell me what you use")
  })

  it("works without a name or a real organisation name", () => {
    for (const orgName of [null, "My Organization", "  "]) {
      const e = welcome({ firstName: null, orgName })
      expect(e.subject).toBe("Welcome to Vantage")
      expect(e.text).toContain("Hi there,")
      expect(e.text).toContain("I saw that you just joined")
      expect(e.text).not.toContain("My Organization")
    }
  })

  it("carries the trial facts in a P.S.", () => {
    const e = welcome()
    expect(e.text).toMatch(/P\.S\. Your 14-day trial runs until December 22, 2026/)
    expect(e.text).toContain("https://app.example.test/login")
    expect(e.html).toContain('href="https://app.example.test/login"')
  })

  it("looks like a personal note: photo in the signature, no button or banner", () => {
    const e = welcome()
    expect(e.html).toContain('src="https://app.example.test/email/enzo.jpg"')
    expect(e.html).toContain("Founder, Vantage")
    expect(e.html).not.toContain("<h1")
    expect(e.html).not.toMatch(/background-color:#312E81/i)
    expect(e.html).not.toContain("linear-" + "gradient")
  })

  it("escapes everything the signup typed", () => {
    const e = welcome({ firstName: HOSTILE, orgName: HOSTILE })
    expect(e.html).not.toContain(HOSTILE)
    expect(e.html).toContain("&lt;b&gt;&quot;x&quot;&amp;&lt;/b&gt;")
    expect(e.subject).not.toMatch(/[\r\n]/)
  })

  it("has a plain-text version with no tags", () => {
    expect(welcome().text).not.toMatch(/<[a-z]/i)
  })
})

describe("signupHeadsUpEmail", () => {
  it("says who signed up and how to reach them", () => {
    const e = headsUp()
    expect(e.subject).toBe("New signup: Riverside Farm Institute (Sarah Miller)")
    expect(e.html).toContain('href="mailto:sarah@riverside.org"')
    expect(e.html).toContain('href="tel:2695550100"')
    expect(headsUp({ phone: "+1 269-555-0100 ext 12" }).html).toContain('href="tel:+12695550100"')
    expect(e.text).toContain("Medium (1,000 – 5,000 donors)")
    expect(e.text).toContain("(269) 555-0100")
  })

  it("leaves out the phone line and size when they were not given", () => {
    const e = headsUp({ phone: null, trialTier: null, fullName: null, orgName: null })
    expect(e.subject).toBe("New signup: sarah@riverside.org")
    expect(e.html).not.toContain("tel:")
    expect(e.text).toContain("Phone: not given")
    expect(e.text).toContain("Size picked: not given")
  })

  it("escapes everything the signup typed", () => {
    const e = headsUp({ fullName: HOSTILE, orgName: HOSTILE, phone: HOSTILE })
    expect(e.html).not.toContain(HOSTILE)
    expect(e.subject).not.toMatch(/[\r\n]/)
  })
})

describe("stalledTrialEmail", () => {
  const base = {
    orgName: "Grace <b>Church</b>",
    ownerName: "Ruth Ames",
    email: "ruth@grace.org",
    phone: "+1 269-555-0142",
    signedUpAt: "2027-01-09T15:00:00Z",
    now: new Date("2027-01-10T16:00:00Z"),
  }

  it("escapes what the signup typed and links email and phone", () => {
    const { html, subject } = stalledTrialEmail(base)
    expect(subject).toBe("No donors yet: Grace <b>Church</b> (1 day in)")
    expect(html).toContain("Grace &lt;b&gt;Church&lt;/b&gt;")
    expect(html).not.toContain("<b>Church")
    expect(html).toContain('href="mailto:ruth@grace.org"')
    expect(html).toContain('href="tel:+12695550142"')
  })

  it("falls back to the owner's name when the organisation has no real name", () => {
    const { subject, text } = stalledTrialEmail({ ...base, orgName: "My Organization", phone: null })
    expect(subject).toBe("No donors yet: Ruth Ames (1 day in)")
    expect(text).toContain("Organisation: not given")
    expect(text).toContain("Phone: not given")
  })
})
