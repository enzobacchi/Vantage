import { describe, expect, it } from "vitest"

import { renderEmail } from "@/lib/mailings/render"

import { renderStatement, type StatementRenderInput } from "./render"
import type { StatementSection } from "./rules"

const ann: StatementSection = {
  donorId: "d1",
  name: "Ann Able",
  address: { street: "1 Elm St", city: "Fargo", state: "ND", zip: "58102" },
  gifts: [
    { date: "2026-01-01", amount: 100, fund: "Building" },
    { date: "2026-06-15", amount: 50.5, fund: null },
    { date: "2026-07-01", amount: -10, fund: null },
  ],
  total: 140.5,
  dafGifts: [{ date: "2026-05-05", amount: 500, fund: "Missions" }],
  dafTotal: 500,
}

const bob: StatementSection = {
  donorId: "d2",
  name: "Bob Able",
  address: { street: "1 Elm St", city: "Fargo", state: "ND", zip: "58102" },
  gifts: [{ date: "2026-04-04", amount: 20, fund: null }],
  total: 20,
  dafGifts: [],
  dafTotal: 0,
}

const cara: StatementSection = {
  donorId: "d3",
  name: "Cara Daf",
  address: { street: null, city: null, state: null, zip: null },
  gifts: [],
  total: 0,
  dafGifts: [{ date: "2026-11-11", amount: 2500, fund: "Building" }],
  dafTotal: 2500,
}

const org = { name: "Sample Outreach", logoUrl: "https://files.example.org/logo.png", postalAddress: "1 Main St\nSpringfield, IL 62701" }

const input = (patch: Partial<StatementRenderInput> = {}): StatementRenderInput => ({
  subject: "Your 2026 giving statement from Sample Outreach",
  year: 2026,
  org,
  statement: { sections: [ann] },
  note: "Thank you for a wonderful year.",
  taxId: "12-3456789",
  taxWording: "Sample Outreach is a 501(c)(3) organisation.\nYour gift is tax-deductible as allowed by law.",
  ...patch,
})

/** The text of a document: tags removed, entities for the five characters put back, spaces squeezed. */
function visible(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
}

describe("renderStatement: the document", () => {
  it("is a complete document with the subject as its title", () => {
    const { html } = renderStatement(input())
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true)
    expect(html).toContain("<title>Your 2026 giving statement from Sample Outreach</title>")
    expect(html).toContain("max-width:600px")
    expect(html).not.toMatch(/<script|<link|@import|var\(--|<style/i)
  })

  it("wears the same header and footer frame as a group email", () => {
    const statement = renderStatement(input()).html
    const group = renderEmail({ subject: "x", look: "branded", blocks: [], org, firstName: null, unsubscribeUrl: "https://app.example.org/unsubscribe/x" }).html
    const headerOf = (html: string) => html.split("\n").find((l) => l.includes('alt="Sample Outreach"'))
    expect(headerOf(statement)).toBe(headerOf(group))
    expect(statement).toContain("Sample Outreach · 1 Main St, Springfield, IL 62701")
  })

  it("shows the organisation's name when there is no usable logo", () => {
    const { html } = renderStatement(input({ org: { ...org, logoUrl: "javascript:alert(1)" } }))
    expect(html).not.toContain("<img")
    expect(html).toContain("<strong")
  })

  it("is deterministic", () => {
    expect(renderStatement(input())).toEqual(renderStatement(input()))
  })
})

describe("renderStatement: what it says", () => {
  it("names the person and their address", () => {
    const text = visible(renderStatement(input()).html)
    expect(text).toContain("Ann Able")
    expect(text).toContain("1 Elm St")
    expect(text).toContain("Fargo, ND 58102")
  })

  it("lists every direct gift in order with its fund, then the total", () => {
    const text = visible(renderStatement(input()).html)
    const at = (s: string) => {
      const i = text.indexOf(s)
      expect(i, s).toBeGreaterThan(-1)
      return i
    }
    expect(at("Your giving in 2026")).toBeLessThan(at("Jan 1, 2026"))
    expect(at("Jan 1, 2026")).toBeLessThan(at("Jun 15, 2026"))
    expect(at("Jun 15, 2026")).toBeLessThan(at("Jul 1, 2026"))
    expect(at("Jul 1, 2026")).toBeLessThan(at("Total"))
    expect(text).toContain("Building")
    expect(text).toContain("$100.00")
    expect(text).toContain("$50.50")
    expect(text).toContain("-$10.00")
    expect(text).toMatch(/Total\s+\$140\.50/)
  })

  it("lists donor-advised fund gifts under their own heading, after the total and outside it", () => {
    const text = visible(renderStatement(input()).html)
    const total = text.indexOf("$140.50")
    const heading = text.indexOf("Through a donor-advised fund")
    expect(heading).toBeGreaterThan(total)
    expect(text.indexOf("May 5, 2026")).toBeGreaterThan(heading)
    expect(text).toContain("$500.00")
    expect(text).toContain("They are not included in the total above.")
    expect(text).not.toContain("$640.50")
  })

  it("lines the columns up the same in every gifts table, whatever the funds say", () => {
    const heads = renderStatement(input()).html.match(/<th [^>]*>/g) ?? []
    // Two people, one of them with donor-advised fund gifts too: three tables of three columns.
    expect(heads.length).toBeGreaterThanOrEqual(6)
    const widths = heads.map((h) => /\swidth="(\d+%)"/.exec(h)?.[1] ?? null)
    for (let i = 0; i < widths.length; i += 3) expect(widths.slice(i, i + 3)).toEqual(["30%", "45%", "25%"])
  })

  it("gives someone who gave only through a donor-advised fund a statement with no total", () => {
    const { html, text } = renderStatement(input({ statement: { sections: [cara] } }))
    const seen = visible(html)
    expect(seen).toContain("Cara Daf")
    expect(seen).toContain("Your gifts this year came through a donor-advised fund.")
    expect(seen).toContain("Nov 11, 2026")
    expect(seen).toContain("$2,500.00")
    expect(seen).not.toMatch(/Total\s+\$/)
    expect(seen).not.toContain("They are not included in the total above.")
    expect(text).not.toContain("Total:")
  })

  it("gives people who share an address a section each, with their own totals", () => {
    const seen = visible(renderStatement(input({ statement: { sections: [ann, bob] } })).html)
    expect(seen.indexOf("Ann Able")).toBeLessThan(seen.indexOf("Bob Able"))
    expect(seen).toMatch(/Total\s+\$140\.50/)
    expect(seen).toMatch(/Total\s+\$20\.00/)
    expect(seen.match(/Your giving in 2026/g)?.length).toBe(2)
    // The tax lines and the note are said once, not once per person.
    expect(seen.match(/No goods or services/g)?.length).toBe(1)
    expect(seen.match(/Thank you for a wonderful year\./g)?.length).toBe(1)
  })

  it("puts the note above the gifts, and leaves it out when there is none", () => {
    const seen = visible(renderStatement(input()).html)
    expect(seen.indexOf("Thank you for a wonderful year.")).toBeLessThan(seen.indexOf("Your giving in 2026"))
    expect(visible(renderStatement(input({ note: null })).html)).not.toContain("Thank you for a wonderful year.")
  })

  it("keeps the note's line breaks", () => {
    const { html } = renderStatement(input({ note: "Line one\nLine two\n\nSecond paragraph" }))
    expect(html).toContain("Line one<br>Line two")
    expect(html).toContain("Second paragraph")
  })

  it("states the tax ID, the tax wording and the goods-and-services line", () => {
    const seen = visible(renderStatement(input()).html)
    expect(seen).toContain("Tax ID: 12-3456789")
    expect(seen).toContain("Sample Outreach is a 501(c)(3) organisation.")
    expect(seen).toContain("Your gift is tax-deductible as allowed by law.")
    expect(seen).toContain("No goods or services were provided in exchange for these gifts.")
  })

  it("leaves out a tax ID or wording that is not set, and still says the goods-and-services line", () => {
    const seen = visible(renderStatement(input({ taxId: null, taxWording: "  " })).html)
    expect(seen).not.toContain("Tax ID")
    expect(seen).toContain("No goods or services were provided in exchange for these gifts.")
  })
})

describe("renderStatement: no way to unsubscribe, and why", () => {
  it("has no Unsubscribe link or word, in the email or its text", () => {
    const { html, text } = renderStatement(input())
    expect(html).not.toMatch(/unsubscribe\//i)
    expect(html).not.toMatch(/>\s*Unsubscribe\s*</)
    expect(text).not.toMatch(/^Unsubscribe/m)
    expect(html.match(/<a /g)).toBeNull()
  })

  it("says why it was sent, with the postal address", () => {
    const { html, text } = renderStatement(input())
    const because =
      "You're receiving this because you gave to Sample Outreach in 2026. It's a record for your taxes, so it is sent even if you've unsubscribed from group email."
    expect(visible(html)).toContain(because)
    expect(text).toContain(because)
    expect(text).toContain("Sample Outreach · 1 Main St, Springfield, IL 62701")
  })
})

describe("renderStatement: plain text", () => {
  it("reads in order", () => {
    const { text } = renderStatement(input())
    expect(text).toBe(
      [
        "Thank you for a wonderful year.",
        "",
        "Ann Able",
        "1 Elm St",
        "Fargo, ND 58102",
        "",
        "YOUR GIVING IN 2026",
        "Jan 1, 2026  $100.00  Building",
        "Jun 15, 2026  $50.50",
        "Jul 1, 2026  -$10.00",
        "Total: $140.50",
        "",
        "THROUGH A DONOR-ADVISED FUND",
        "These gifts came through a donor-advised fund, and the fund's sponsor provides their tax receipt. They are not included in the total above.",
        "May 5, 2026  $500.00  Missions",
        "",
        "Sample Outreach is a 501(c)(3) organisation.",
        "Your gift is tax-deductible as allowed by law.",
        "Tax ID: 12-3456789",
        "No goods or services were provided in exchange for these gifts.",
        "",
        "----",
        "Sample Outreach · 1 Main St, Springfield, IL 62701",
        "You're receiving this because you gave to Sample Outreach in 2026. It's a record for your taxes, so it is sent even if you've unsubscribed from group email.",
        "",
      ].join("\n"),
    )
  })
})

describe("renderStatement: hostile input", () => {
  const hostile = `"><script>alert(1)</script><img src=x onerror=alert(1)>`
  const section: StatementSection = {
    ...ann,
    name: hostile,
    address: { street: hostile, city: hostile, state: "<b>", zip: "'" },
    gifts: [{ date: "2026-01-01", amount: 1, fund: hostile }],
    dafGifts: [{ date: "2026-01-02", amount: 1, fund: hostile }],
  }
  const { html } = renderStatement(
    input({
      subject: `${hostile}\nsecond line`,
      org: { name: hostile, logoUrl: null, postalAddress: hostile },
      statement: { sections: [section] },
      note: hostile,
      taxId: hostile,
      taxWording: hostile,
    }),
  )

  it("never lets input become markup", () => {
    expect(html).not.toContain("<script")
    expect(html).not.toContain("<img src=x")
    expect(html).not.toMatch(/onerror=alert\(1\)>/)
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
  })

  it("adds no tag or attribute of its own", () => {
    const tags = (h: string) => (h.match(/<[a-zA-Z][^>"]*(?:"[^"]*"[^>"]*)*>/g) ?? []).map((t) => t.replace(/"[^"]*"/g, '""'))
    const plain = renderStatement(
      input({
        org: { name: "x", logoUrl: null, postalAddress: "x" },
        statement: { sections: [{ ...section, name: "x", address: { street: "x", city: "x", state: "x", zip: "x" }, gifts: [{ date: "2026-01-01", amount: 1, fund: "x" }], dafGifts: [{ date: "2026-01-02", amount: 1, fund: "x" }] }] },
        note: "x",
        taxId: "x",
        taxWording: "x",
        subject: "x",
      }),
    ).html
    expect(tags(html)).toEqual(tags(plain))
  })

  it("keeps the subject to one line in the title", () => {
    expect(html).toMatch(/<title>[^\n]*second line<\/title>/)
  })

  it("links nothing, even an address typed into the note", () => {
    const linked = renderStatement(input({ note: "See https://example.org/give and write to a@b.org" })).html
    expect(linked).not.toContain("<a ")
  })
})
