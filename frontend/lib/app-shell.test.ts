import { describe, expect, it } from "vitest"

import {
  getInitials,
  isNavView,
  navigationToDonor,
  navigationToView,
  v2ActiveItem,
  V2_MENU,
  viewHref,
  type V2MenuItem,
} from "./app-shell"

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

/* ───────── Experience v2 menu ───────── */

const allItems = (items: readonly V2MenuItem[]): V2MenuItem[] =>
  items.flatMap((item) => [item, ...(item.children ?? [])])

describe("V2_MENU", () => {
  it("lists the main groups in order, with Setup apart", () => {
    expect(V2_MENU.main.map((group) => group.map((item) => item.id))).toEqual([
      ["home"],
      ["donors", "major-gifts"],
      ["giving", "campaigns"],
      ["mailings", "reports"],
    ])
    expect(V2_MENU.setup.map((item) => item.id)).toEqual(["connections", "settings"])
  })

  it("nests Tasks under Donors and Log a gift under Giving; the map is not a menu item", () => {
    const donors = V2_MENU.main[1][0]
    const giving = V2_MENU.main[2][0]
    expect(donors.children?.map((c) => c.id)).toEqual(["tasks"])
    expect(giving.children?.map((c) => c.id)).toEqual(["log-gift"])
  })

  it("labels and targets each item as agreed", () => {
    const flat = allItems([...V2_MENU.main.flat(), ...V2_MENU.setup])
    const byId = Object.fromEntries(flat.map((item) => [item.id, item]))
    expect(byId.home).toMatchObject({ label: "Home", view: "dashboard" })
    expect(byId.donors).toMatchObject({ label: "Donors", view: "donor-crm" })
    expect(byId.map).toBeUndefined()
    expect(byId.tasks).toMatchObject({ label: "Tasks", view: "tasks" })
    expect(byId["major-gifts"]).toMatchObject({ label: "Major gifts", href: "/dashboard/pipeline" })
    expect(byId.giving).toMatchObject({ label: "Giving", view: "donations" })
    expect(byId["log-gift"]).toMatchObject({ label: "Log a gift", href: "/dashboard/donations/entry" })
    expect(byId.campaigns).toMatchObject({ label: "Campaigns", href: "/dashboard/campaigns" })
    expect(byId.mailings).toMatchObject({ label: "Mailings", href: "/dashboard/mailings" })
    expect(byId.reports).toMatchObject({ label: "Reports", view: "saved-reports" })
    expect(byId.connections).toMatchObject({ label: "Connections", href: "/settings?tab=integrations" })
    expect(byId.settings).toMatchObject({ label: "Settings", href: "/settings" })
    expect(flat).toHaveLength(11)
  })

  it("gives every item exactly one target", () => {
    for (const item of allItems([...V2_MENU.main.flat(), ...V2_MENU.setup])) {
      expect(Boolean(item.view) !== Boolean(item.href), item.id).toBe(true)
    }
  })

  it("has no entry for screens that do not exist yet", () => {
    const labels = allItems([...V2_MENU.main.flat(), ...V2_MENU.setup]).map((item) => item.label)
    for (const missing of ["Grants"]) expect(labels).not.toContain(missing)
  })
})

describe("v2ActiveItem", () => {
  it.each([
    ["/dashboard", "", "home"],
    ["/dashboard", "?view=dashboard", "home"],
    ["/dashboard", "?view=donor-crm", "donors"],
    ["/dashboard", "view=donor-crm&donorId=abc", "donors"],
    ["/dashboard", "?view=donor-map", "donors"],
    ["/dashboard", "?view=tasks", "tasks"],
    ["/dashboard", "?view=donations", "giving"],
    ["/dashboard", "?view=saved-reports", "reports"],
    ["/dashboard/pipeline", "", "major-gifts"],
    ["/dashboard/pipeline/anything", "", "major-gifts"],
    ["/dashboard/campaigns", "", "campaigns"],
    ["/dashboard/campaigns", "?campaign=abc", "campaigns"],
    ["/dashboard/mailings", "", "mailings"],
    ["/dashboard/mailings/3f2758aa-0000-4000-8000-000000000000", "", "mailings"],
    ["/dashboard/donations/entry", "", "log-gift"],
    ["/settings", "", "settings"],
    ["/settings", "?tab=team", "settings"],
    ["/settings", "?tab=integrations", "connections"],
    ["/settings/anything", "", "settings"],
    ["/donors/abc", "", "donors"],
    ["/dashboard/donors/abc", "", "donors"],
    ["/dashboard", "?view=nonsense", null],
    ["/dashboard/routes", "", null],
    ["/chat", "", null],
    ["/", "", null],
  ])("%s %s is %s", (pathname, search, expected) => {
    expect(v2ActiveItem(pathname, search)).toBe(expected)
  })

  it("marks exactly one item for every menu address", () => {
    for (const item of allItems([...V2_MENU.main.flat(), ...V2_MENU.setup])) {
      const href = item.view ? viewHref(item.view) : item.href!
      const [pathname, query = ""] = href.split("?")
      expect(v2ActiveItem(pathname, query), item.id).toBe(item.id)
    }
  })
})
