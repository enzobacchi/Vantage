/**
 * Builds the email: one HTML document made of tables and inline styles (so
 * Outlook shows it correctly) and a plain-text twin. It lives outside the app's
 * styles, so colours are literal. Every piece of text and every attribute that
 * came from input is escaped, and every link and picture address is checked
 * again here, so input never becomes markup. Pure and deterministic.
 */

import { greetingLine } from "./blocks"
import { linkify, safeHref, safeHttpUrl } from "./links"
import type { Block, Look } from "./types"
import { youtubeId, youtubeThumbnail, youtubeWatchUrl } from "./youtube"

export interface RenderInput {
  subject: string
  look: Look
  blocks: Block[]
  org: { name: string; logoUrl: string | null; postalAddress: string }
  firstName: string | null
  /** The footer link (the public page). */
  unsubscribeUrl: string
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
const INK = "#1a1a1a"
const LINK = "#1f3a8a"
const GREY = "#555555"
const RULE = "#dddddd"
const BODY = `font-family:${FONT};font-size:16px;line-height:24px;color:${INK};text-align:left;`
const LINK_STYLE = `color:${LINK};text-decoration:underline;`
const MAX_WIDTH = 600

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

const oneLine = (s: string): string => s.replace(/[\r\n\t\u2028\u2029]+/g, " ").trim()
const lines = (s: string): string => s.replace(/\r\n?/g, "\n")

/** Paragraphs of a text block: a blank line starts a new one. */
function paragraphs(text: string): string[] {
  return lines(text)
    .split(/\n(?:[ \t]*\n)+/)
    .map((p) => p.trim())
    .filter(Boolean)
}

function inline(line: string): string {
  return linkify(line)
    .map((run) => (run.href ? `<a href="${escapeHtml(run.href)}" style="${LINK_STYLE}">${escapeHtml(run.text)}</a>` : escapeHtml(run.text)))
    .join("")
}

function postalLine(address: string): string {
  return lines(address)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join(", ")
}

function row(inner: string, padBottom = 16): string {
  return `<tr><td style="${BODY}padding:0 0 ${padBottom}px 0;">${inner}</td></tr>`
}

function buttonHtml(label: string, href: string): string {
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>` +
    `<td bgcolor="${LINK}" style="background-color:${LINK};border-radius:6px;padding:14px 24px;">` +
    `<a href="${escapeHtml(href)}" style="font-family:${FONT};font-size:16px;line-height:20px;font-weight:bold;color:#ffffff;text-decoration:none;display:inline-block;">${escapeHtml(label)}</a>` +
    `</td></tr></table>`
  )
}

function imageHtml(src: string, alt: string, width: number, href: string | null): string {
  const img = `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" width="${width}" style="max-width:100%;height:auto;display:block;border:0">`
  return href ? `<a href="${escapeHtml(href)}" style="text-decoration:none;">${img}</a>` : img
}

function imageWidth(width: number | null): number {
  if (width === null || !Number.isFinite(width)) return MAX_WIDTH
  return Math.min(Math.max(1, Math.floor(width)), MAX_WIDTH)
}

interface Piece {
  html: string
  text: string
}

function renderBlock(block: Block, firstName: string | null): Piece | null {
  switch (block.type) {
    case "greeting": {
      const line = greetingLine(block, firstName)
      return { html: row(`<p style="margin:0;">${escapeHtml(line)}</p>`), text: oneLine(line) }
    }
    case "heading": {
      const t = oneLine(block.text)
      if (!t) return null
      return {
        html: row(`<h2 style="margin:0;font-family:${FONT};font-size:22px;line-height:30px;font-weight:bold;color:${INK};">${escapeHtml(t)}</h2>`),
        text: t.toUpperCase(),
      }
    }
    case "text": {
      const paras = paragraphs(block.text)
      if (paras.length === 0) return null
      const html = paras
        .map((p) => `<p style="margin:0 0 16px 0;">${p.split("\n").map(inline).join("<br>")}</p>`)
        .join("")
      return { html: row(html, 0), text: paras.join("\n\n") }
    }
    case "image": {
      const src = safeHttpUrl(block.url)
      if (!src) return null
      const href = block.href ? safeHref(block.href) : null
      const alt = oneLine(block.alt)
      return {
        html: row(imageHtml(src, alt, imageWidth(block.width), href)),
        text: `[Picture: ${alt}]${href ? `\n${href}` : ""}`,
      }
    }
    case "video": {
      const id = youtubeId(block.url)
      if (!id) return null
      const watch = youtubeWatchUrl(id)
      const label = oneLine(block.label) || "Watch the video"
      const cover = imageHtml(youtubeThumbnail(id), "Video", MAX_WIDTH, watch)
      return {
        html: row(`${cover}<div style="height:12px;line-height:12px;font-size:12px;">&nbsp;</div>${buttonHtml(label, watch)}`),
        text: `${label}: ${watch}`,
      }
    }
    case "button": {
      const href = safeHref(block.href)
      const label = oneLine(block.label)
      if (!href || !label) return null
      return { html: row(buttonHtml(label, href)), text: `${label}: ${href}` }
    }
    case "divider":
      return {
        html: row(`<div style="border-top:1px solid ${RULE};height:1px;line-height:1px;font-size:1px;">&nbsp;</div>`),
        text: "----",
      }
  }
}

export function renderEmail(input: RenderInput): { html: string; text: string } {
  const orgName = oneLine(input.org.name)
  const address = postalLine(input.org.postalAddress)
  const footerLine = [orgName, address].filter(Boolean).join(" · ")
  const because = `You are getting this because you are in ${orgName}'s records.`
  const unsubscribe = safeHttpUrl(input.unsubscribeUrl)

  const pieces = input.blocks.map((b) => renderBlock(b, input.firstName)).filter((p): p is Piece => p !== null)

  let header = ""
  if (input.look === "branded") {
    const logo = input.org.logoUrl ? safeHttpUrl(input.org.logoUrl) : null
    // Outlook ignores max-height, so the height attribute keeps a large logo small there;
    // everywhere else the style wins and a small logo is not stretched.
    const mark = logo
      ? `<img src="${escapeHtml(logo)}" alt="${escapeHtml(orgName)}" height="56" style="display:block;border:0;max-height:56px;max-width:100%;height:auto;width:auto;">`
      : `<strong style="font-family:${FONT};font-size:18px;line-height:24px;color:${INK};">${escapeHtml(orgName)}</strong>`
    header = row(mark, 24)
  }

  const footer =
    `<tr><td style="font-family:${FONT};font-size:13px;line-height:20px;color:${GREY};text-align:left;padding:16px 0 0 0;border-top:1px solid ${RULE};">` +
    `<p style="margin:0 0 8px 0;">${escapeHtml(footerLine)}</p>` +
    `<p style="margin:0;">${escapeHtml(because)}<br>` +
    (unsubscribe ? `<a href="${escapeHtml(unsubscribe)}" style="${LINK_STYLE}">Unsubscribe</a>` : "Unsubscribe") +
    `</p></td></tr>`

  const title = escapeHtml(oneLine(input.subject))
  const html = [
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
    header,
    ...pieces.map((p) => p.html),
    footer,
    "</table>",
    "<!--[if mso]></td></tr></table><![endif]-->",
    "</td></tr></table>",
    "</body>",
    "</html>",
    "",
  ].join("\n")

  const text =
    [
      ...pieces.map((p) => p.text),
      ["----", footerLine, because, `Unsubscribe: ${unsubscribe ?? ""}`.trimEnd()].join("\n"),
    ].join("\n\n") + "\n"

  return { html, text }
}
