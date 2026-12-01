import { describe, expect, it } from "vitest"

import { getInitials, isNavView, navigationToDonor, navigationToView, viewHref } from "./app-shell"

describe("viewHref", () => {
  it("gives each screen one address", () => {
    expect(viewHref("dashboard")).toBe("/dashboard")
    expect(viewHref("donor-crm")).toBe("/dashboard?view=donor-crm")
    expect(viewHref("tasks")).toBe("/dashboard?view=tasks")
    expect(viewHref("donor-map")).toBe("/dashboard?view=donor-map")
    expect(viewHref("donations")).toBe("/dashboard?view=donations")
    expect(viewHref("saved-reports")).toBe("/dashboard?view=saved-reports")
  })

  it("sends Settings to the settings page, not the old in-dashboard screen", () => {
    expect(viewHref("settings")).toBe("/settings")
  })
})

describe("isNavView", () => {
  it("accepts the known views only", () => {
    expect(isNavView("donor-map")).toBe(true)
    expect(isNavView("settings")).toBe(true)
    expect(isNavView("crm")).toBe(false)
    expect(isNavView(null)).toBe(false)
  })
})

describe("navigationToView", () => {
  it("on the dashboard, swaps the view in place and keeps the other parameters", () => {
    expect(navigationToView("donor-map", "/dashboard", "")).toEqual({
      method: "replace",
      href: "/dashboard?view=donor-map",
    })
    expect(navigationToView("saved-reports", "/dashboard", "view=donor-map&reportId=abc")).toEqual({
      method: "replace",
      href: "/dashboard?view=saved-reports&reportId=abc",
    })
  })

  it("on the dashboard, Dashboard clears every parameter", () => {
    expect(navigationToView("dashboard", "/dashboard", "view=tasks")).toEqual({
      method: "replace",
      href: "/dashboard",
    })
  })

  it("from any other screen, goes to the view's address", () => {
    for (const pathname of ["/dashboard/pipeline", "/dashboard/donors/123", "/dashboard/donations/entry", "/settings"]) {
      expect(navigationToView("donor-crm", pathname, "tab=billing")).toEqual({
        method: "push",
        href: "/dashboard?view=donor-crm",
      })
      expect(navigationToView("dashboard", pathname, "")).toEqual({ method: "push", href: "/dashboard" })
    }
  })

  it("Settings always opens the settings page", () => {
    expect(navigationToView("settings", "/dashboard", "view=tasks")).toEqual({ method: "push", href: "/settings" })
    expect(navigationToView("settings", "/dashboard/pipeline", "")).toEqual({ method: "push", href: "/settings" })
  })
})

describe("navigationToDonor", () => {
  it("on the dashboard, switches to the donor list (the donor is handed over in memory)", () => {
    expect(navigationToDonor("d1", "/dashboard")).toEqual({
      method: "replace",
      href: "/dashboard?view=donor-crm",
    })
  })

  it("from any other screen, carries the donor in the address", () => {
    expect(navigationToDonor("0b9f-1", "/dashboard/pipeline")).toEqual({
      method: "push",
      href: "/dashboard?view=donor-crm&donorId=0b9f-1",
    })
    expect(navigationToDonor("a b", "/settings").href).toBe("/dashboard?view=donor-crm&donorId=a%20b")
  })
})

describe("getInitials", () => {
  it("uses first and last name", () => {
    expect(getInitials("Ada Lovelace", "ada@example.org")).toBe("AL")
    expect(getInitials("  Mary  Jane   Watson ", "")).toBe("MW")
  })

  it("uses two letters of a single name", () => {
    expect(getInitials("Cher", "")).toBe("CH")
  })

  it("falls back to the email, then to a question mark", () => {
    expect(getInitials("", "zed@example.org")).toBe("ZE")
    expect(getInitials("   ", "")).toBe("?")
  })
})
