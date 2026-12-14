import { createHash } from "node:crypto"

import { describe, expect, it } from "vitest"

import { escapeHtml, renderEmail, type RenderInput } from "./render"
import type { Block } from "./types"

const FILE = `https://files.example.org/mailing-images/org-1/${"a".repeat(32)}.png`
const UNSUB = "https://app.example.org/unsubscribe/" + "A".repeat(43)

const blocks: Block[] = [
  { id: "1", type: "greeting", salutation: "Hi", fallback: "Friend" },
  { id: "2", type: "heading", text: "Thank you" },
  { id: "3", type: "text", text: "First line\nsecond line with https://example.org/give.\n\nSecond paragraph" },
  { id: "4", type: "image", url: FILE, alt: "Volunteers", href: "https://example.org/photos", width: 900, height: 400 },
  { id: "5", type: "video", url: "https://youtu.be/dQw4w9WgXcQ", label: "Watch the video" },
  { id: "6", type: "button", label: "Give now", href: "https://example.org/give" },
  { id: "7", type: "divider" },
]

const input = (patch: Partial<RenderInput> = {}): RenderInput => ({
  subject: "A note from us",
  look: "branded",
  blocks,
  org: { name: "Sample Outreach", logoUrl: "https://files.example.org/logo.png", postalAddress: "1 Main St\nSpringfield, IL 62701" },
  firstName: "Maria",
  unsubscribeUrl: UNSUB,
  ...patch,
})

/** The attribute names used by the tags of a document, with every quoted value removed. */
function tagsWithoutValues(html: string): string[] {
  const tags = html.match(/<[a-zA-Z][^>"]*(?:"[^"]*"[^>"]*)*>/g) ?? []
  return tags.map((t) => t.replace(/"[^"]*"/g, '""'))
}

describe("escapeHtml", () => {
  it("escapes the five characters", () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe("&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;")
  })
})

describe("renderEmail: structure", () => {
  it("is a complete document", () => {
    const { html } = renderEmail(input())
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true)
    expect(html).toContain('<html lang="en">')
    expect(html).toContain("<meta charset=")
    expect(html).toContain('name="viewport"')
    expect(html).toContain('<meta name="color-scheme" content="light dark">')
    expect(html).toContain("<title>A note from us</title>")
    expect(html).toContain('<table role="presentation"')
    expect(html).toContain("max-width:600px")
    expect(html).not.toMatch(/<script|<link|@import|var\(--|<style/i)
  })

  it("renders every block type in the branded look", () => {
    const { html } = renderEmail(input())
    expect(html).toContain('alt="Sample Outreach"')
    expect(html).toContain("Hi Maria,")
    expect(html).toContain("Thank you")
    expect(html).toContain("First line<br>second line with ")
    expect(html).toContain('<a href="https://example.org/give"')
    expect(html).toContain("Second paragraph")
    expect(html).toContain(`src="${FILE}"`)
    expect(html).toContain('alt="Volunteers"')
    expect(html).toContain('width="600"')
    expect(html).toContain('href="https://example.org/photos"')
    expect(html).toContain("max-width:100%;height:auto;display:block;border:0")
    expect(html).toContain('src="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"')
    expect(html).toContain('alt="Video"')
    expect(html).toContain('href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"')
    expect(html).toContain("Watch the video")
    expect(html).toContain('href="https://example.org/give"')
    expect(html).toContain("Give now")
    expect(html).toContain("border-top:1px solid")
  })

  it("renders the plain look without a header", () => {
    const branded = renderEmail(input()).html
    const plain = renderEmail(input({ look: "plain" })).html
    expect(branded).toContain('alt="Sample Outreach"')
    expect(plain).not.toContain('alt="Sample Outreach"')
    expect(plain).toContain("Hi Maria,")
    const noLogo = renderEmail(input({ org: { name: "Sample Outreach", logoUrl: null, postalAddress: "1 Main St" } })).html
    expect(noLogo).toContain("<strong")
    expect(noLogo).toContain("Sample Outreach</strong>")
    expect(noLogo).not.toContain("<img src=\"https://files.example.org/logo.png")
  })

  it("uses the fallback greeting when there is no first name", () => {
    expect(renderEmail(input({ firstName: null })).html).toContain("Hi Friend,")
    expect(renderEmail(input({ firstName: null })).text).toContain("Hi Friend,")
  })

  it("has the footer and the unsubscribe link in both looks and in the text", () => {
    for (const look of ["branded", "plain"] as const) {
      const { html, text } = renderEmail(input({ look }))
      expect(html).toContain("Sample Outreach · 1 Main St, Springfield, IL 62701")
      expect(html).toContain("You are getting this because you are in Sample Outreach&#39;s records.")
      expect(html).toContain(`<a href="${UNSUB}"`)
      expect(html).toContain(">Unsubscribe</a>")
      expect(html).toContain("#555555")
      expect(text).toContain("Sample Outreach · 1 Main St, Springfield, IL 62701")
      expect(text).toContain("You are getting this because you are in Sample Outreach's records.")
      expect(text).toContain(`Unsubscribe: ${UNSUB}`)
    }
  })

  it("shows the word Unsubscribe without a link when the address is not usable", () => {
    const { html } = renderEmail(input({ unsubscribeUrl: "javascript:alert(1)" }))
    expect(html).toContain("Unsubscribe")
    expect(html).not.toContain("javascript:")
    expect(html).not.toMatch(/<a [^>]*>Unsubscribe<\/a>/)
  })

  it("skips blocks without content or with unusable parts", () => {
    const skip: Block[] = [
      { id: "1", type: "text", text: "   " },
      { id: "2", type: "heading", text: "" },
      { id: "3", type: "image", url: "", alt: "x", href: null, width: null, height: null },
      { id: "4", type: "image", url: "data:image/png;base64,AAAA", alt: "x", href: null, width: null, height: null },
      { id: "5", type: "image", url: "javascript:alert(1)", alt: "x", href: null, width: null, height: null },
      { id: "6", type: "video", url: "https://vimeo.com/1", label: "Go" },
      { id: "7", type: "button", label: "Go", href: "javascript:alert(1)" },
      { id: "8", type: "button", label: "  ", href: "https://a.org" },
    ]
    const { html, text } = renderEmail(input({ blocks: skip, look: "plain" }))
    expect(html).not.toMatch(/<img|<h2/)
    expect(html).not.toContain('<p style="margin:0 0 16px 0;">')
    expect(html).not.toContain("data:")
    expect(html).not.toContain("javascript:")
    expect(text).not.toContain("Picture")
    expect(text).not.toContain("Go:")
  })

  it("keeps images to 600 wide and uses the stated width when smaller", () => {
    const small: Block[] = [{ id: "1", type: "image", url: FILE, alt: "x", href: null, width: 320, height: 100 }]
    expect(renderEmail(input({ blocks: small })).html).toContain('width="320"')
    const unknown: Block[] = [{ id: "1", type: "image", url: FILE, alt: "x", href: null, width: null, height: null }]
    expect(renderEmail(input({ blocks: unknown })).html).toContain('width="600"')
    expect(renderEmail(input({ blocks: small })).html).not.toMatch(/<a href[^>]*><img/)
  })

  it("makes the button a padded table cell with a link", () => {
    const { html } = renderEmail(input({ blocks: [blocks[5]] }))
    expect(html).toMatch(/<td[^>]*bgcolor="#[0-9a-f]{6}"[^>]*padding:14px 24px[^>]*><a href="https:\/\/example\.org\/give"[^>]*>Give now<\/a><\/td>/)
  })

  it("never uses the Vantage gradient colours or CSS variables", () => {
    const { html, text } = renderEmail(input())
    expect(html + text).not.toMatch(/#007A3F|#21E0D6/i)
    expect(html).not.toMatch(/var\(/)
  })

  it("is deterministic", () => {
    expect(renderEmail(input())).toEqual(renderEmail(input()))
  })
})

describe("renderEmail: plain text", () => {
  it("reads in order", () => {
    const { text } = renderEmail(input())
    const at = (s: string) => text.indexOf(s)
    expect(text).toContain("Hi Maria,")
    expect(at("THANK YOU")).toBeGreaterThan(at("Hi Maria,"))
    expect(text).toContain("First line\nsecond line with https://example.org/give.")
    expect(text).toContain("[Picture: Volunteers]\nhttps://example.org/photos")
    expect(text).toContain("Watch the video: https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    expect(text).toContain("Give now: https://example.org/give")
    expect(text).toContain("----")
    expect(at("Unsubscribe:")).toBeGreaterThan(at("----"))
    expect(text.endsWith("\n")).toBe(true)
    expect(text).not.toContain("<")
  })
})

describe("renderEmail: hostile input", () => {
  const evil = `<script>alert(1)</script>"><img src=x onerror=alert(1)>'`
  const hostile = (): RenderInput => ({
    subject: `Hi\r\nBcc: x@y.org ${evil}`,
    look: "branded",
    blocks: [
      { id: "1", type: "greeting", salutation: "Hi", fallback: evil },
      { id: "2", type: "heading", text: evil },
      { id: "3", type: "text", text: `${evil}\njavascript:alert(1) https://example.org/a"><script>x</script>` },
      { id: "4", type: "image", url: FILE + `"><script>`, alt: evil, href: "javascript:alert(1)", width: 1e9, height: 1 },
      { id: "5", type: "image", url: "data:image/svg+xml,<svg onload=alert(1)>", alt: evil, href: null, width: null, height: null },
      { id: "6", type: "image", url: "ftp://evil.test/a.png", alt: evil, href: null, width: null, height: null },
      { id: "7", type: "video", url: `https://www.youtube.com/watch?v=dQw4w9WgXcQ"><script>`, label: evil },
      { id: "8", type: "video", url: "https://youtu.be/dQw4w9WgXcQ", label: evil },
      { id: "9", type: "button", label: evil, href: "javascript:alert(1)" },
      { id: "10", type: "button", label: evil, href: `https://example.org/"onmouseover="alert(1)` },
      { id: "11", type: "button", label: evil, href: "data:text/html,<script>alert(1)</script>" },
    ],
    org: { name: evil, logoUrl: `javascript:alert(1)`, postalAddress: `${evil}\n${evil}` },
    firstName: evil,
    unsubscribeUrl: "https://app.example.org/u/1",
  })

  it("leaves no markup of its own", () => {
    const { html, text } = renderEmail(hostile())
    expect(html).not.toMatch(/<script/i)
    for (const tag of tagsWithoutValues(html)) expect(tag).not.toMatch(/\son[a-z]+\s*=/i)
    expect(html).not.toMatch(/href="javascript:/i)
    expect(html).not.toMatch(/src="(?!https?:)/i)
    expect(html).not.toContain("data:image")
    expect(html).not.toContain("<img src=x")
    expect(html).not.toContain("ftp://")
    expect(text).not.toMatch(/ftp:\/\/|data:/)
  })

  it("keeps the subject to one line in the title", () => {
    const { html } = renderEmail(hostile())
    const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? ""
    expect(title).not.toMatch(/[\r\n]/)
    expect(title).toContain("Bcc: x@y.org")
    expect(title).toContain("&lt;script&gt;")
  })

  it("omits the logo for a bad address and shows the name instead", () => {
    const { html } = renderEmail(hostile())
    expect(html).not.toMatch(/<img[^>]*src="javascript/)
    expect(html).toContain("<strong")
  })

  it("never links an address that fails the checks, only escaped ones", () => {
    const { html } = renderEmail(hostile())
    const hrefs = Array.from(html.matchAll(/href="([^"]*)"/g)).map((m) => m[1])
    for (const h of hrefs) expect(h).toMatch(/^https?:\/\//)
  })

  it("escapes the greeting name and footer", () => {
    const { html } = renderEmail(hostile())
    expect(html).toContain("Hi &lt;script&gt;alert(1)&lt;/script&gt;")
    expect(html).toContain("&quot;&gt;&lt;img src=x onerror=alert(1)&gt;")
  })
})

/**
 * Group email must not change by a single character when the code around it
 * does (the header and footer shell is shared with year-end statements). If one
 * of these fails, the email people receive has changed: only update the value
 * when that is what was asked for.
 */
describe("renderEmail: pinned output", () => {
  const sha = (s: string) => createHash("sha256").update(s).digest("hex")
  const cases: [string, Partial<RenderInput>, string][] = [
    ["branded, with a logo", {}, "5026b610faeb10991655b2ec415880de204170b15ee49b937ed8a13bc6189af7"],
    ["plain", { look: "plain" }, "d41a28d8fcec4b602eaae57309deb6d00a0ab421613ca7d6713b63a44f5c9366"],
    ["branded, no logo, no first name", { org: { name: "Sample & Sons", logoUrl: null, postalAddress: "" }, firstName: null }, "952bdbe6daa1ce2292196302632fe576459a04011ba0a3c901468988690636d5"],
    ["no blocks, unusable unsubscribe address", { blocks: [], unsubscribeUrl: "javascript:alert(1)" }, "5c9649f15afe885c74e4ace4a9f8aa81de9f4cad5912d9c6f14f886f44962d36"],
  ]
  it.each(cases)("%s", (_name, patch, pinned) => {
    const { html, text } = renderEmail(input(patch))
    expect(sha(html + "\u0000" + text)).toBe(pinned)
  })
})
