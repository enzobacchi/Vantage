/**
 * Builds the email: one HTML document made of tables and inline styles (so
 * Outlook shows it correctly) and a plain-text twin. It lives outside the app's
 * styles, so colours are literal. Every piece of text and every attribute that
 * came from input is escaped, and every link and picture address is checked
 * again here, so input never becomes markup. Pure and deterministic.
 */

import { greetingLine } from "./blocks"
import { linkify, safeHref, safeHttpUrl } from "./links"
import {
  documentHtml,
  escapeHtml,
  FONT,
  footerLineOf,
  footerRow,
  headerRow,
  INK,
  lines,
  LINK,
  LINK_STYLE,
  MAX_WIDTH,
  oneLine,
  row,
  RULE,
} from "./shell"
import type { Block, Look } from "./types"
import { youtubeId, youtubeThumbnail, youtubeWatchUrl } from "./youtube"

export { escapeHtml }

export interface RenderInput {
  subject: string
  look: Look
  blocks: Block[]
  org: { name: string; logoUrl: string | null; postalAddress: string }
  firstName: string | null
  /** The footer link (the public page). */
  unsubscribeUrl: string
}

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
  const footerLine = footerLineOf(input.org)
  const because = `You are getting this because you are in ${orgName}'s records.`
  const unsubscribe = safeHttpUrl(input.unsubscribeUrl)

  const pieces = input.blocks.map((b) => renderBlock(b, input.firstName)).filter((p): p is Piece => p !== null)

  const footer = footerRow(
    footerLine,
    `${escapeHtml(because)}<br>` +
      (unsubscribe ? `<a href="${escapeHtml(unsubscribe)}" style="${LINK_STYLE}">Unsubscribe</a>` : "Unsubscribe"),
  )

  const html = documentHtml({
    subject: input.subject,
    header: input.look === "branded" ? headerRow(input.org) : "",
    rows: pieces.map((p) => p.html),
    footer,
  })

  const text =
    [
      ...pieces.map((p) => p.text),
      ["----", footerLine, because, `Unsubscribe: ${unsubscribe ?? ""}`.trimEnd()].join("\n"),
    ].join("\n\n") + "\n"

  return { html, text }
}
