// Builders for Vantage's own HTML emails. Tables and inline styles only,
// literal colours (mail is drawn outside the app's CSS), light mode only.

export const EMAIL_SANS =
  "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif"
export const EMAIL_SERIF = "Georgia, 'Times New Roman', serif"

const INK = "#14132E"
const INK_SOFT = "#55546E"
const INK_FAINT = "#6F6E87"
const INDIGO = "#312E81"
const MARIGOLD = "#F5A20B"
const BORDER = "#E2E2EE"
const GROUND = "#F7F7FB"

const DEFAULT_REASON = "You're getting this because you have a Vantage account."

export function esc(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

const dot = (size: number) =>
  `<span style="display:inline-block;width:${size}px;height:${size}px;border-radius:50%;background-color:${MARIGOLD};vertical-align:middle;"></span>`

/**
 * The mark as a picture (mail programs do not draw SVG), served by the app itself. Always the
 * production address: an email is read outside the app, wherever it was sent from.
 */
export const EMAIL_MARK_URL = "https://app.vantagedonorai.com/email-mark.png"

/**
 * The head of every email: the mark (indigo V, marigold dot) beside "Vantage", as in the app's
 * menu. The picture has no alt text, so a reader whose mail program hides pictures sees the name alone.
 */
const EMAIL_HEAD = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;"><tr>
<td style="padding:0 10px 0 0;vertical-align:middle;"><img src="${EMAIL_MARK_URL}" width="32" height="32" alt="" border="0" style="display:block;width:32px;height:32px;border:0;"></td>
<td style="vertical-align:middle;font-family:${EMAIL_SANS};font-size:22px;line-height:28px;font-weight:700;letter-spacing:-0.01em;color:${INK};">Vantage</td>
</tr></table>`

/** `title` and `reason` are plain text; `bodyHtml` is trusted HTML from the helpers below. */
export function emailShell(input: { title: string; bodyHtml: string; reason?: string }): string {
  const reason = input.reason ?? DEFAULT_REASON
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${GROUND}" style="background-color:${GROUND};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="max-width:560px;width:100%;background-color:#FFFFFF;border:1px solid ${BORDER};border-radius:20px;">
<tr><td style="padding:32px;font-family:${EMAIL_SANS};color:${INK};">
${EMAIL_HEAD}
<h1 style="margin:0 0 16px;font-family:${EMAIL_SANS};font-size:24px;line-height:32px;font-weight:700;color:${INK};">${esc(input.title)}</h1>
${input.bodyHtml}
<div style="margin:32px 0 0;padding:16px 0 0;border-top:1px solid ${BORDER};font-family:${EMAIL_SANS};font-size:13px;line-height:20px;color:${INK_FAINT};">
<div>Vantage · See who needs you.</div>
<div>${esc(reason)}</div>
</div>
</td></tr>
</table>
</td></tr>
</table>`
}

export function emailParagraph(html: string): string {
  return `<p style="margin:0 0 16px;font-family:${EMAIL_SANS};font-size:16px;line-height:26px;color:${INK};">${html}</p>`
}

export function emailSmall(html: string): string {
  return `<p style="margin:16px 0 0;font-family:${EMAIL_SANS};font-size:14px;line-height:22px;color:${INK_SOFT};">${html}</p>`
}

export function emailButton(href: string, label: string): string {
  return `<div style="margin:24px 0;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td bgcolor="${INDIGO}" style="background-color:${INDIGO};border-radius:12px;">
<a href="${esc(href)}" style="display:inline-block;padding:14px 24px;font-family:${EMAIL_SANS};font-size:16px;line-height:24px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:12px;">${esc(label)}</a>
</td></tr></table>
</div>`
}

export function emailLinkFallback(href: string): string {
  const safe = esc(href)
  return emailSmall(
    `If the button doesn't work, copy this link into your browser:<br><span style="color:${INDIGO};word-break:break-all;">${safe}</span>`,
  )
}

/** Scout's block for the weekly digest. `bodyHtml` is trusted. */
export function emailScoutBlock(heading: string, bodyHtml: string): string {
  return `<div style="margin:0 0 16px;padding:20px 24px;border:1px solid ${BORDER};border-radius:20px;">
<div style="margin:0 0 12px;font-family:${EMAIL_SANS};font-size:14px;line-height:20px;font-weight:700;color:${INK};">${dot(10)} ${esc(heading)}</div>
<div style="font-family:${EMAIL_SERIF};">${bodyHtml}</div>
</div>`
}

export function teamInviteEmailHtml(input: {
  inviterName?: string | null
  orgName: string
  roleLabel: string
  toEmail: string
  link: string
  expiry?: string | null
}): string {
  const org = esc(input.orgName)
  const role = esc(input.roleLabel)
  const inviter = input.inviterName?.trim()
  const tail = `on Vantage as a <strong>${role}</strong>, where the team keeps track of donors, gifts and who needs a call.`
  const lead = inviter
    ? `<strong>${esc(inviter)}</strong> invited you to join <strong>${org}</strong> ${tail}`
    : `You've been invited to join <strong>${org}</strong> ${tail}`
  const expiry = input.expiry?.trim()
  const small =
    `This invitation is for ${esc(input.toEmail)}.` +
    (expiry ? ` It works for ${esc(expiry)}.` : "") +
    " If you weren't expecting it, ignore this email."
  return emailShell({
    title: `Join ${input.orgName} on Vantage`,
    bodyHtml: emailParagraph(lead) + emailButton(input.link, "Accept invitation") + emailLinkFallback(input.link) + emailSmall(small),
    reason: "You're getting this because someone invited this address to Vantage.",
  })
}

/** Called with Supabase's `{{ .ConfirmationURL }}` placeholder, which must come through unchanged. */
export function confirmSignupEmailHtml(confirmationUrl: string): string {
  return emailShell({
    title: "Confirm your email",
    bodyHtml:
      emailParagraph("One step left. Confirm this is your address and Vantage is ready for you.") +
      emailButton(confirmationUrl, "Confirm email") +
      emailLinkFallback(confirmationUrl),
    reason:
      "You're getting this because this address was used to sign up for Vantage. If that wasn't you, ignore this email.",
  })
}

export function passwordResetEmailBody(resetLink: string): { title: string; bodyHtml: string; reason: string } {
  return {
    title: "Set a new password",
    bodyHtml:
      emailParagraph("Someone asked to reset the password for your Vantage account. If it was you, choose a new one.") +
      emailButton(resetLink, "Set a new password") +
      emailLinkFallback(resetLink) +
      emailSmall("If you didn't ask for this, ignore this email. Your password stays as it is."),
    reason: "You're getting this because a password reset was asked for this address.",
  }
}
