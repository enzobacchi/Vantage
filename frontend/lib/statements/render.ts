/**
 * Builds a year-end statement email: the organisation's header, an optional
 * note, then for each person at the address their name, address and every
 * gift with a total, gifts through a donor-advised fund under their own
 * heading (outside the total), the tax lines, and a footer that says why it
 * was sent. HTML (tables and inline styles, in the frame group email uses)
 * and a plain-text twin.
 *
 * It has no Unsubscribe link, on purpose: a statement is a record for someone's
 * taxes and also goes to people who unsubscribed from group email. Nothing in
 * it is a link at all. Every piece of input is escaped. Totals are the ones the
 * database added up; nothing is summed here. Pure and deterministic.
 */

import {
  BODY,
  documentHtml,
  escapeHtml,
  FONT,
  footerLineOf,
  footerRow,
  GREY,
  headerRow,
  INK,
  lines,
  oneLine,
  row,
  RULE,
} from "@/lib/mailings/shell"

import { addressLines, type FrozenStatement, type StatementGift, type StatementSection } from "./rules"
import { becauseLine, giftDate, givingHeading, money, STATEMENT_WORDS as W } from "./words"

export interface StatementRenderInput {
  subject: string
  year: number
  /** The organisation as donors see it: the sending name, logo and postal address. */
  org: { name: string; logoUrl: string | null; postalAddress: string }
  statement: FrozenStatement
  note: string | null
  taxId: string | null
  taxWording: string | null
}

const CELL = `font-family:${FONT};font-size:15px;line-height:22px;color:${INK};padding:8px 0;border-top:1px solid ${RULE};vertical-align:top;`
const HEAD = `font-family:${FONT};font-size:13px;line-height:20px;color:${GREY};font-weight:normal;padding:0 0 6px 0;`
const H2 = `margin:0;font-family:${FONT};font-size:20px;line-height:28px;font-weight:bold;color:${INK};`
const H3 = `margin:0 0 4px 0;font-family:${FONT};font-size:16px;line-height:24px;font-weight:bold;color:${INK};`
const SMALL = `margin:0 0 8px 0;font-family:${FONT};font-size:14px;line-height:21px;color:${GREY};`

/** Typed text as paragraphs: a blank line starts a new one, a line break stays a line break. */
function paragraphsOf(text: string): string[][] {
  return lines(text)
    .split(/\n(?:[ \t]*\n)+/)
    .map((p) =>
      p
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean),
    )
    .filter((p) => p.length > 0)
}

function paragraphsHtml(paras: string[][]): string {
  return paras.map((p) => `<p style="margin:0 0 16px 0;">${p.map(escapeHtml).join("<br>")}</p>`).join("")
}

function giftsTable(gifts: StatementGift[], total: number | null): string {
  const head =
    // Fixed shares, so the columns sit in the same place in every table of a statement.
    `<tr><th scope="col" align="left" width="30%" style="${HEAD}text-align:left;">${W.dateCol}</th>` +
    `<th scope="col" align="left" width="45%" style="${HEAD}text-align:left;">${W.fundCol}</th>` +
    `<th scope="col" align="right" width="25%" style="${HEAD}text-align:right;">${W.amountCol}</th></tr>`
  const body = gifts
    .map(
      (g) =>
        `<tr><td style="${CELL}white-space:nowrap;padding-right:12px;">${escapeHtml(giftDate(g.date))}</td>` +
        `<td style="${CELL}padding-right:12px;">${g.fund ? escapeHtml(oneLine(g.fund)) : "&nbsp;"}</td>` +
        `<td align="right" style="${CELL}white-space:nowrap;text-align:right;">${escapeHtml(money(g.amount))}</td></tr>`,
    )
    .join("")
  const foot =
    total === null
      ? ""
      : `<tr><td colspan="2" style="${CELL}border-top:2px solid ${INK};font-weight:bold;">${W.total}</td>` +
        `<td align="right" style="${CELL}border-top:2px solid ${INK};font-weight:bold;white-space:nowrap;text-align:right;">${escapeHtml(money(total))}</td></tr>`
  return `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${head}${body}${foot}</table>`
}

const giftText = (g: StatementGift): string => [giftDate(g.date), money(g.amount), g.fund ? oneLine(g.fund) : ""].filter(Boolean).join("  ")

function sectionPieces(section: StatementSection, year: number): { html: string[]; text: string[] } {
  const name = oneLine(section.name)
  const address = addressLines(section.address).map(oneLine)
  const hasDirect = section.gifts.length > 0
  const hasDaf = section.dafGifts.length > 0
  const dafWhy = hasDirect ? `${W.dafWhy} ${W.dafNotInTotal}` : W.dafWhy

  const html: string[] = [
    row(`<p style="margin:0;"><strong>${escapeHtml(name)}</strong>${address.map((l) => `<br>${escapeHtml(l)}`).join("")}</p>`),
    row(`<h2 style="${H2}">${escapeHtml(givingHeading(year))}</h2>`, 12),
    row(hasDirect ? giftsTable(section.gifts, section.total) : `<p style="margin:0;">${escapeHtml(W.dafOnly)}</p>`, 24),
  ]
  const text: string[] = [[name, ...address].join("\n")]
  text.push(
    [givingHeading(year).toUpperCase(), ...(hasDirect ? [...section.gifts.map(giftText), `${W.total}: ${money(section.total)}`] : [W.dafOnly])].join("\n"),
  )

  if (hasDaf) {
    html.push(row(`<h3 style="${H3}">${escapeHtml(W.dafHeading)}</h3><p style="${SMALL}">${escapeHtml(dafWhy)}</p>${giftsTable(section.dafGifts, null)}`, 24))
    text.push([W.dafHeading.toUpperCase(), dafWhy, ...section.dafGifts.map(giftText)].join("\n"))
  }
  return { html, text }
}

export function renderStatement(input: StatementRenderInput): { html: string; text: string } {
  const footerLine = footerLineOf(input.org)
  const because = becauseLine(input.org.name, input.year)

  const rows: string[] = []
  const text: string[] = []

  const note = input.note ? paragraphsOf(input.note) : []
  if (note.length > 0) {
    rows.push(row(paragraphsHtml(note), 0))
    text.push(note.map((p) => p.join("\n")).join("\n\n"))
  }

  input.statement.sections.forEach((section, i) => {
    if (i > 0) rows.push(row(`<div style="border-top:1px solid ${RULE};height:1px;line-height:1px;font-size:1px;">&nbsp;</div>`, 24))
    const pieces = sectionPieces(section, input.year)
    rows.push(...pieces.html)
    text.push(...pieces.text)
  })

  // The tax lines, once for the whole email.
  const wording = input.taxWording ? paragraphsOf(input.taxWording).flat() : []
  const taxId = input.taxId ? oneLine(input.taxId) : ""
  const taxLines = [...wording, ...(taxId ? [`${W.taxIdLabel}: ${taxId}`] : []), W.noGoods]
  rows.push(
    `<tr><td style="${BODY}font-size:14px;line-height:21px;padding:0 0 24px 0;">` +
      taxLines.map((l) => `<p style="margin:0 0 8px 0;">${escapeHtml(l)}</p>`).join("") +
      `</td></tr>`,
  )
  text.push(taxLines.join("\n"))

  const html = documentHtml({
    subject: input.subject,
    header: headerRow(input.org),
    rows,
    footer: footerRow(footerLine, escapeHtml(because)),
  })

  return { html, text: [...text, ["----", footerLine, because].join("\n")].join("\n\n") + "\n" }
}
