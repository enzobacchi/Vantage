import { describe, expect, it } from "vitest"

import { MAILINGS_TABS, mailingsTabHref, mailingsTabOf } from "./tabs"
import { TEMPLATES_HREF } from "@/lib/templates/rules"

describe("Mailings tabs", () => {
  it("opens on Group emails, then Templates", () => {
    expect(MAILINGS_TABS.map((t) => t.label)).toEqual(["Group emails", "Templates"])
    expect(MAILINGS_TABS[0].key).toBe("emails")
  })
  it("reads a tab from the address and nothing else", () => {
    expect(mailingsTabOf("templates")).toBe("templates")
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
  })
})
