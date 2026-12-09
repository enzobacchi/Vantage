import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import {
  EMAIL_MARK_URL,
  EMAIL_SANS,
  EMAIL_SERIF,
  confirmSignupEmailHtml,
  emailButton,
  emailLinkFallback,
  emailParagraph,
  emailScoutBlock,
  emailShell,
  emailSmall,
  esc,
  passwordResetEmailBody,
  teamInviteEmailHtml,
} from "./email-layout"

const HOSTILE = `<script>alert(1)</script> "Q" & Co`
const ESCAPED = `&lt;script&gt;alert(1)&lt;/script&gt; &quot;Q&quot; &amp; Co`
// Built in pieces so the colour lint guard does not flag the old gradient values.
const FORBIDDEN = ["#007A" + "3F", "#21E0" + "D6", "linear-gradient", "var(", "Inter", "<style"]

function expectClean(html: string) {
  for (const word of FORBIDDEN) expect(html).not.toContain(word)
  // The mark in the head is the only picture an email may carry.
  const pictures = html.match(/<img[^>]*>/g) ?? []
  expect(pictures.length).toBeLessThanOrEqual(1)
  for (const picture of pictures) expect(picture).toContain(`src="${EMAIL_MARK_URL}"`)
  expect(html).not.toContain("<script>")
  expect(html).not.toContain("&amp;lt;")
  expect(html).not.toContain("&amp;amp;")
  expect(html).not.toContain("&amp;quot;")
}

describe("esc", () => {
  it("escapes the four characters", () => {
    expect(esc(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;")
  })
})

describe("the mark", () => {
  it("is a picture the live app serves", () => {
    expect(EMAIL_MARK_URL).toBe("https://app.vantagedonorai.com/email-mark.png")
    expect(readFileSync(new URL("../../public/email-mark.png", import.meta.url)).subarray(1, 4).toString()).toBe("PNG")
  })
})

describe("emailShell", () => {
  const html = emailShell({ title: HOSTILE, bodyHtml: "<p>Body</p>" })
  it("has the frame", () => {
    expect(html).toContain('<table role="presentation" width="100%"')
    expect(html).toContain("#F7F7FB")
    expect(html).toContain("max-width:560px")
    expect(html).toContain("#E2E2EE")
    expect(html).toContain(`<img src="${EMAIL_MARK_URL}" width="32" height="32" alt=""`)
    expect(html).toContain(">Vantage</td>")
    expect(html).toContain("Vantage · See who needs you.")
    expect(html).toContain("<p>Body</p>")
    expect(html).not.toContain("<html")
  })
  it("escapes the title once", () => {
    expect(html).toContain(ESCAPED)
    expectClean(html)
  })
  it("uses the default and a custom reason", () => {
    expect(html).toContain("You're getting this because you have a Vantage account.")
    const custom = emailShell({ title: "T", bodyHtml: "", reason: HOSTILE })
    expect(custom).toContain(ESCAPED)
    expect(custom).not.toContain("because you have a Vantage account")
  })
  it("uses the sans stack", () => {
    expect(EMAIL_SANS).toContain("'Plus Jakarta Sans'")
    expect(html).toContain(EMAIL_SANS)
  })
})

describe("helpers", () => {
  it("paragraph and small take trusted HTML", () => {
    expect(emailParagraph("<strong>x</strong>")).toContain("<strong>x</strong>")
    expect(emailParagraph("x")).toContain("#14132E")
    expect(emailSmall("x")).toContain("#55546E")
  })
  it("button is bulletproof and escaped", () => {
    const html = emailButton(`https://x.test/?a="1"&b=2`, HOSTILE)
    expect(html).toContain('<table role="presentation"')
    expect(html).toContain('bgcolor="#312E81"')
    expect(html).toContain("display:inline-block")
    expect(html).toContain("padding:14px 24px")
    expect(html).toContain("color:#FFFFFF")
    expect(html).toContain("text-decoration:none")
    expect(html).toContain('href="https://x.test/?a=&quot;1&quot;&amp;b=2"')
    expect(html).toContain(ESCAPED)
    expectClean(html)
  })
  it("link fallback escapes and breaks long links", () => {
    const html = emailLinkFallback(`https://x.test/?a="1"`)
    expect(html).toContain("If the button doesn't work, copy this link into your browser:")
    expect(html).toContain("https://x.test/?a=&quot;1&quot;")
    expect(html).toContain("word-break:break-all")
    expect(html).toContain("#312E81")
  })
  it("scout block", () => {
    const html = emailScoutBlock(HOSTILE, "<p>Words</p>")
    expect(html).toContain("#F5A20B")
    expect(html).toContain("border-radius:20px")
    expect(html).toContain("padding:20px 24px")
    expect(html).toContain(ESCAPED)
    expect(html).toContain("<p>Words</p>")
    expect(EMAIL_SERIF).toBe("Georgia, 'Times New Roman', serif")
    expectClean(html)
  })
})

describe("teamInviteEmailHtml", () => {
  const base = { orgName: HOSTILE, roleLabel: "Member", toEmail: `a"b&c@x.test`, link: `https://x.test/join?t="1"&u=2` }
  it("with inviter and expiry", () => {
    const html = teamInviteEmailHtml({ ...base, inviterName: HOSTILE, expiry: "48 hours" })
    expect(html).toContain(`<strong>${ESCAPED}</strong> invited you to join <strong>${ESCAPED}</strong> on Vantage as a <strong>Member</strong>, where the team keeps track of donors, gifts and who needs a call.`)
    expect(html).toContain(`Join ${ESCAPED} on Vantage`)
    expect(html).toContain("Accept invitation")
    expect(html).toContain('href="https://x.test/join?t=&quot;1&quot;&amp;u=2"')
    expect(html).toContain("This invitation is for a&quot;b&amp;c@x.test.")
    expect(html).toContain(" It works for 48 hours.")
    expect(html).toContain(" If you weren't expecting it, ignore this email.")
    expect(html).toContain("You're getting this because someone invited this address to Vantage.")
    expectClean(html)
  })
  it("without inviter or expiry", () => {
    for (const inviterName of [undefined, null, "", "   "]) {
      const html = teamInviteEmailHtml({ ...base, orgName: "Grace", inviterName })
      expect(html).toContain("You've been invited to join <strong>Grace</strong> on Vantage as a <strong>Member</strong>, where the team keeps track of donors, gifts and who needs a call.")
      expect(html).not.toContain("invited you to join")
      expect(html).not.toContain("It works for")
    }
  })
})

describe("confirmSignupEmailHtml", () => {
  const html = confirmSignupEmailHtml("{{ .ConfirmationURL }}")
  it("keeps the template placeholder unchanged", () => {
    expect(html).toContain('href="{{ .ConfirmationURL }}"')
    expect(html.split("{{ .ConfirmationURL }}").length).toBe(3)
  })
  it("has the words", () => {
    expect(html).toContain("Confirm your email")
    expect(html).toContain("One step left. Confirm this is your address and Vantage is ready for you.")
    expect(html).toContain("Confirm email")
    expect(html).toContain("You're getting this because this address was used to sign up for Vantage. If that wasn't you, ignore this email.")
    expectClean(html)
  })
})

describe("passwordResetEmailBody", () => {
  const link = `https://x.test/reset?a="1"&b=2`
  const { title, bodyHtml, reason } = passwordResetEmailBody(link)
  it("has the words", () => {
    expect(title).toBe("Set a new password")
    expect(reason).toBe("You're getting this because a password reset was asked for this address.")
    expect(bodyHtml).toContain("Someone asked to reset the password for your Vantage account. If it was you, choose a new one.")
    expect(bodyHtml).toContain("Set a new password")
    expect(bodyHtml).toContain("If you didn't ask for this, ignore this email. Your password stays as it is.")
    expect(bodyHtml).toContain('href="https://x.test/reset?a=&quot;1&quot;&amp;b=2"')
    expectClean(emailShell({ title, bodyHtml, reason }))
  })
})

describe("confirm-signup.html", () => {
  // The file is what gets pasted into Supabase's confirm-sign-up template.
  it("equals what the layout code produces", () => {
    const file = readFileSync(new URL("../email-templates/confirm-signup.html", import.meta.url), "utf8")
    expect(file.trimEnd()).toBe(confirmSignupEmailHtml("{{ .ConfirmationURL }}"))
  })
})
