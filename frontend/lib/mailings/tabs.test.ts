import { describe, expect, it } from "vitest"

import { MAILINGS_TABS, mailingsTabHref, mailingsTabOf } from "./tabs"
import { STATEMENTS_HREF } from "@/lib/statements/words"
import { TEMPLATES_HREF } from "@/lib/templates/rules"

describe("Mailings tabs", () => {
  it("opens on Group emails, then Year-end statements, then Templates", () => {
    expect(MAILINGS_TABS.map((t) => t.label)).toEqual(["Group emails", "Year-end statements", "Templates"])
    expect(MAILINGS_TABS[0].key).toBe("emails")
  })
  it("reads a tab from the address and nothing else", () => {
    expect(mailingsTabOf("templates")).toBe("templates")
    expect(mailingsTabOf("statements")).toBe("statements")
    expect(mailingsTabOf("year-end")).toBeNull()
    expect(mailingsTabOf("emails")).toBe("emails")
    expect(mailingsTabOf("Templates")).toBeNull()
    expect(mailingsTabOf("trends")).toBeNull()
    expect(mailingsTabOf("")).toBeNull()
    expect(mailingsTabOf(null)).toBeNull()
  })
  it("gives each tab an address the screen reads back", () => {
    expect(mailingsTabHref("emails")).toBe("/dashboard/mailings")
    expect(mailingsTabHref("templates")).toBe(TEMPLATES_HREF)
    expect(mailingsTabOf(new URL(TEMPLATES_HREF, "http://x").searchParams.get("tab"))).toBe("templates")
    expect(mailingsTabHref("statements")).toBe(STATEMENTS_HREF)
    expect(mailingsTabOf(new URL(STATEMENTS_HREF, "http://x").searchParams.get("tab"))).toBe("statements")
  })
})
