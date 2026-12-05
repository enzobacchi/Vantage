import { describe, expect, it } from "vitest"

import {
  isEmail,
  isToken,
  linkify,
  normaliseEmail,
  parseEmailList,
  safeHref,
  safeHttpUrl,
  unsubscribeHeaders,
  unsubscribeLinks,
} from "./links"

describe("isEmail", () => {
  it("accepts ordinary addresses", () => {
    expect(isEmail("dana@example.org")).toBe(true)
    expect(isEmail("dana.w+gifts@mail.example.org")).toBe(true)
  })
  it("refuses anything a mail header could misread", () => {
    for (const bad of [
      "",
      "dana",
      "dana@",
      "@example.org",
      "dana@example",
      "a@b@example.org",
      "dana @example.org",
      " dana@example.org",
      "dana@example.org\n",
      "dana@example.org\r\nBcc: x@y.org",
      "a,b@example.org",
      "a;b@example.org",
      "<a@example.org>",
      '"a"@example.org',
      "a'b@example.org",
      "a(b)@example.org",
      "a[b]@example.org",
      "a\\b@example.org",
      "dana@exa mple.org",
      "dana@.example.org",
      "dana@example..org",
      "dana@example.org.",
      ".dana@example.org",
      "da..na@example.org",
    ]) {
      expect(isEmail(bad), JSON.stringify(bad)).toBe(false)
    }
  })
  it("caps the lengths", () => {
    expect(isEmail(`${"a".repeat(64)}@example.org`)).toBe(true)
    expect(isEmail(`${"a".repeat(65)}@example.org`)).toBe(false)
    expect(isEmail(`a@${"b".repeat(250)}.org`)).toBe(false)
  })
})

describe("normaliseEmail", () => {
  it("trims and lower-cases the key", () => {
    expect(normaliseEmail("  Dana@Example.ORG ")).toEqual({ email: "Dana@Example.ORG", key: "dana@example.org" })
    expect(normaliseEmail("nope")).toBeNull()
  })
})

describe("parseEmailList", () => {
  it("splits on commas, semicolons, spaces and new lines", () => {
    expect(parseEmailList("a@x.org, b@x.org;c@x.org\nd@x.org  e@x.org")).toEqual({
      valid: ["a@x.org", "b@x.org", "c@x.org", "d@x.org", "e@x.org"],
      invalid: [],
    })
  })
  it("takes the part in angle brackets", () => {
    expect(parseEmailList('Dana Whitfield <dana@x.org>, "Lee, Pat" <pat@x.org>').valid).toEqual(["dana@x.org", "pat@x.org"])
  })
  it("does not swallow neighbours of a bracketed address", () => {
    expect(parseEmailList("a@x.org Dana <d@x.org>").valid).toEqual(["a@x.org", "d@x.org"])
  })
  it("de-duplicates by lower-case key and keeps order", () => {
    expect(parseEmailList("B@x.org a@x.org b@X.org").valid).toEqual(["B@x.org", "a@x.org"])
  })
  it("reports the invalid ones", () => {
    const r = parseEmailList("a@x.org, nope, b@, javascript:alert(1)")
    expect(r.valid).toEqual(["a@x.org"])
    expect(r.invalid).toEqual(["nope", "b@", "javascript:alert(1)"])
  })
  it("handles empty input", () => {
    expect(parseEmailList("  \n ")).toEqual({ valid: [], invalid: [] })
  })
})

describe("safeHttpUrl", () => {
  it("accepts http and https and returns the normalised address", () => {
    expect(safeHttpUrl(" https://example.org ")).toBe("https://example.org/")
    expect(safeHttpUrl("http://example.org/a?b=c#d")).toBe("http://example.org/a?b=c#d")
  })
  it("refuses everything else", () => {
    for (const bad of [
      "",
      "example.org",
      "//example.org",
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "mailto:a@example.org",
      "ftp://example.org",
      "https://",
      "https://exa mple.org",
      "https://example.org/a b",
      "https://example.org/\nx",
      "https://user:pw@example.org",
      "https:\\\\example.org",
      `https://example.org/${"a".repeat(2000)}`,
    ]) {
      expect(safeHttpUrl(bad), JSON.stringify(bad.slice(0, 40))).toBeNull()
    }
  })
})

describe("safeHref", () => {
  it("accepts http, https and plain mailto", () => {
    expect(safeHref("https://example.org/give")).toBe("https://example.org/give")
    expect(safeHref("mailto:dana@example.org")).toBe("mailto:dana@example.org")
  })
  it("refuses mailto with a query, a bad address or a fragment", () => {
    expect(safeHref("mailto:dana@example.org?cc=x@y.org")).toBeNull()
    expect(safeHref("mailto:dana@example.org?subject=hi")).toBeNull()
    expect(safeHref("mailto:nope")).toBeNull()
    expect(safeHref("mailto:a@b.org,c@d.org")).toBeNull()
    expect(safeHref("mailto:dana@example.org#x")).toBeNull()
    expect(safeHref("mailto:")).toBeNull()
    expect(safeHref("mailto:%0d%0aBcc:x@y.org")).toBeNull()
  })
  it("refuses scripts and look-alikes", () => {
    expect(safeHref("javascript:alert(1)")).toBeNull()
    expect(safeHref("java\tscript:alert(1)")).toBeNull()
    expect(safeHref("data:text/html;base64,AAAA")).toBeNull()
    expect(safeHref("//evil.test")).toBeNull()
    expect(safeHref("tel:+15550100")).toBeNull()
    expect(safeHref("vbscript:x")).toBeNull()
  })
})

describe("linkify", () => {
  it("returns no runs for empty text", () => {
    expect(linkify("")).toEqual([])
  })
  it("splits text around a link", () => {
    expect(linkify("Give at https://example.org/give today")).toEqual([
      { text: "Give at ", href: null },
      { text: "https://example.org/give", href: "https://example.org/give" },
      { text: " today", href: null },
    ])
  })
  it("leaves trailing punctuation outside the link", () => {
    expect(linkify("See https://example.org/a.")).toEqual([
      { text: "See ", href: null },
      { text: "https://example.org/a", href: "https://example.org/a" },
      { text: ".", href: null },
    ])
    expect(linkify("(https://example.org/a)!")[2]).toEqual({ text: ")!", href: null })
  })
  it("never links anything but http and https", () => {
    for (const t of ["javascript:alert(1)", "mailto:a@b.org", "www.example.org", "data:text/html,x", "ftp://x.org"]) {
      expect(linkify(t).every((r) => r.href === null), t).toBe(true)
    }
  })
  it("does not run a link into markup characters", () => {
    const runs = linkify('go https://example.org/a"><img src=x onerror=alert(1)>')
    const linked = runs.filter((r) => r.href)
    expect(linked).toHaveLength(1)
    expect(linked[0].text).toBe("https://example.org/a")
    expect(runs.map((r) => r.text).join("")).toBe('go https://example.org/a"><img src=x onerror=alert(1)>')
  })
  it("keeps the text intact across runs", () => {
    const t = "a https://x.org/1, b https://y.org/2\nc"
    expect(linkify(t).map((r) => r.text).join("")).toBe(t)
  })
})

describe("isToken", () => {
  it("wants exactly 43 url-safe characters", () => {
    expect(isToken("A".repeat(43))).toBe(true)
    expect(isToken("a-_Z0".repeat(8) + "abc")).toBe(true)
    expect(isToken("A".repeat(42))).toBe(false)
    expect(isToken("A".repeat(44))).toBe(false)
    expect(isToken("A".repeat(42) + "=")).toBe(false)
    expect(isToken("A".repeat(42) + "\n")).toBe(false)
    expect(isToken("")).toBe(false)
  })
})

describe("unsubscribe links", () => {
  const token = "A".repeat(43)
  it("builds both addresses and strips a trailing slash", () => {
    expect(unsubscribeLinks("https://app.example.org/", token)).toEqual({
      page: `https://app.example.org/unsubscribe/${token}`,
      oneClick: `https://app.example.org/api/mailings/unsubscribe?t=${token}`,
    })
    expect(unsubscribeLinks("https://app.example.org", token).page).toBe(`https://app.example.org/unsubscribe/${token}`)
  })
  it("builds the headers", () => {
    expect(unsubscribeHeaders("https://x.org/u?t=1")).toEqual({
      "List-Unsubscribe": "<https://x.org/u?t=1>",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    })
  })
})
