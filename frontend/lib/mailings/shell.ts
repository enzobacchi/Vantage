/**
 * The frame every email sent through Mailings shares: the document, the
 * organisation's header and the grey footer, plus the small helpers that keep
 * input from becoming markup. A group email (`render.ts`) and a year-end
 * statement (`lib/statements/render.ts`) fill in the middle. Tables and inline
 * styles so Outlook shows it correctly; colours are literal because an email
 * lives outside the app's styles. Pure and deterministic.
 *
 * Group email's output is pinned character for character by `render.test.ts`:
 * a change here changes every email.
 */

import { safeHttpUrl } from "./links"

export const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
export const INK = "#1a1a1a"
export const LINK = "#1f3a8a"
export const GREY = "#555555"
export const RULE = "#dddddd"
export const BODY = `font-family:${FONT};font-size:16px;line-height:24px;color:${INK};text-align:left;`
export const LINK_STYLE = `color:${LINK};text-decoration:underline;`
export const MAX_WIDTH = 600

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

export const oneLine = (s: string): string => s.replace(/[\r\n\t\u2028\u2029]+/g, " ").trim()
export const lines = (s: string): string => s.replace(/\r\n?/g, "\n")

/** A typed postal address on one line. */
export function postalLine(address: string): string {
  return lines(address)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join(", ")
}

/** One full-width row of the email. */
export function row(inner: string, padBottom = 16): string {
  return `<tr><td style="${BODY}padding:0 0 ${padBottom}px 0;">${inner}</td></tr>`
}

/** "Sample Outreach · 1 Main St, Springfield" for the footer. */
export function footerLineOf(org: { name: string; postalAddress: string }): string {
  return [oneLine(org.name), postalLine(org.postalAddress)].filter(Boolean).join(" · ")
}

/** The organisation's logo, or its name in bold when there is no usable logo. */
export function headerRow(org: { name: string; logoUrl: string | null }): string {
  const orgName = oneLine(org.name)
  const logo = org.logoUrl ? safeHttpUrl(org.logoUrl) : null
  // Outlook ignores max-height, so the height attribute keeps a large logo small there;
  // everywhere else the style wins and a small logo is not stretched.
  const mark = logo
    ? `<img src="${escapeHtml(logo)}" alt="${escapeHtml(orgName)}" height="56" style="display:block;border:0;max-height:56px;max-width:100%;height:auto;width:auto;">`
    : `<strong style="font-family:${FONT};font-size:18px;line-height:24px;color:${INK};">${escapeHtml(orgName)}</strong>`
  return row(mark, 24)
}

/**
 * The grey footer under a rule: the organisation's line, then one closing
 * paragraph. `closingHtml` is markup the caller has already escaped.
 */
export function footerRow(footerLine: string, closingHtml: string): string {
  return (
    `<tr><td style="font-family:${FONT};font-size:13px;line-height:20px;color:${GREY};text-align:left;padding:16px 0 0 0;border-top:1px solid ${RULE};">` +
    `<p style="margin:0 0 8px 0;">${escapeHtml(footerLine)}</p>` +
    `<p style="margin:0;">${closingHtml}</p></td></tr>`
  )
}

/** The whole document around its rows. `header` may be empty (the plain look). */
export function documentHtml(args: { subject: string; header: string; rows: string[]; footer: string }): string {
  const title = escapeHtml(oneLine(args.subject))
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    '<meta name="supported-color-schemes" content="light dark">',
    `<title>${title}</title>`,
    "</head>",
    `<body style="margin:0;padding:0;background-color:#ffffff;" bgcolor="#ffffff">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color:#ffffff;"><tr><td align="left" style="padding:24px 16px;">`,
    `<!--[if mso]><table role="presentation" width="${MAX_WIDTH}" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:${MAX_WIDTH}px;">`,
    args.header,
    ...args.rows,
    args.footer,
    "</table>",
    "<!--[if mso]></td></tr></table><![endif]-->",
    "</td></tr></table>",
    "</body>",
    "</html>",
    "",
  ].join("\n")
}
