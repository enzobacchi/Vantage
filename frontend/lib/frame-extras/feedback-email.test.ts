import { describe, expect, it } from "vitest"

import { buildFeedbackEmail, pagePath, type FeedbackEmailInput } from "./feedback-email"

const base: FeedbackEmailInput = {
  typeLabel: "Bug",
  message: "It broke",
  userId: "user-1",
  orgId: "org-1",
  senderName: "Ann Lee",
  senderEmail: "ann@example.org",
  orgName: "SALT Outreach",
  referer: "https://app.example.com/dashboard/donors",
}

describe("pagePath", () => {
  it("keeps the path only, never the host or what follows the question mark", () => {
    expect(pagePath("https://app.example.com/dashboard/donors?donorId=abc#x")).toBe("/dashboard/donors")
  })
  it("is null for missing, unparseable or non-http values", () => {
    expect(pagePath(null)).toBeNull()
    expect(pagePath("")).toBeNull()
    expect(pagePath("not a url")).toBeNull()
    expect(pagePath("javascript:alert(1)")).toBeNull()
  })
  it("cuts at 200 characters", () => {
    const out = pagePath("https://a.com/" + "x".repeat(400))
    expect(out?.length).toBe(200)
  })
})

describe("buildFeedbackEmail subject", () => {
  it("includes the organisation", () => {
    expect(buildFeedbackEmail(base).subject).toBe("[Vantage Feedback] Bug — SALT Outreach")
  })
  it("leaves it out when unknown", () => {
    expect(buildFeedbackEmail({ ...base, orgName: null }).subject).toBe("[Vantage Feedback] Bug")
  })
  it("strips line breaks", () => {
    const { subject } = buildFeedbackEmail({ ...base, orgName: "A\r\nBcc: x@y.z" })
    expect(subject).not.toMatch(/[\r\n]/)
  })
})

describe("buildFeedbackEmail html", () => {
  it("escapes every inserted value", () => {
    const evil = `<b>"x"</b> & 'y'`
    const { html } = buildFeedbackEmail({
      ...base,
      typeLabel: evil,
      message: `${evil}\nline2`,
      senderName: evil,
      senderEmail: "a@b.com",
      orgName: evil,
      referer: "https://h.com/p?q=<script>",
    })
    expect(html).not.toContain("<b>")
    expect(html).not.toContain("<script>")
    expect(html).toContain("&lt;b&gt;&quot;x&quot;&lt;/b&gt; &amp; &#39;y&#39;")
    expect(html).toContain("<br>line2")
  })
  it("shows name and email, or what is known", () => {
    expect(buildFeedbackEmail(base).html).toContain("Ann Lee &lt;ann@example.org&gt;")
    expect(buildFeedbackEmail({ ...base, senderName: null }).html).toContain("ann@example.org")
    expect(buildFeedbackEmail({ ...base, senderEmail: null }).html).toContain("Ann Lee")
  })
  it("falls back to ids", () => {
    const { html } = buildFeedbackEmail({ ...base, senderName: null, senderEmail: null, orgName: null })
    expect(html).toContain("User user-1")
    expect(html).toContain("Organisation org-1")
  })
  it("shows the page only when known", () => {
    expect(buildFeedbackEmail(base).html).toContain("/dashboard/donors")
    expect(buildFeedbackEmail({ ...base, referer: null }).html).not.toContain(">Page<")
  })
  it("has the heading and the message", () => {
    const { html } = buildFeedbackEmail(base)
    expect(html).toContain("<h2")
    expect(html).toContain("New Feedback: Bug")
    expect(html).toContain("It broke")
  })
})

describe("replyTo", () => {
  it("is the sender's email when it is one address", () => {
    expect(buildFeedbackEmail(base).replyTo).toBe("ann@example.org")
  })
  it("is refused for several addresses or a line break", () => {
    expect(buildFeedbackEmail({ ...base, senderEmail: "a@b.com, c@d.com" }).replyTo).toBeUndefined()
    expect(buildFeedbackEmail({ ...base, senderEmail: "a@b.com\nBcc: c@d.com" }).replyTo).toBeUndefined()
    expect(buildFeedbackEmail({ ...base, senderEmail: "a@b.com;c@d.com" }).replyTo).toBeUndefined()
    expect(buildFeedbackEmail({ ...base, senderEmail: "<a@b.com>" }).replyTo).toBeUndefined()
    expect(buildFeedbackEmail({ ...base, senderEmail: "a@@b.com" }).replyTo).toBeUndefined()
  })
  it("is undefined without an email", () => {
    expect(buildFeedbackEmail({ ...base, senderEmail: null }).replyTo).toBeUndefined()
  })
})
